//! Bounded loopback pipe for browser-extension pairing (product §6.1/§24,
//! ADR 0035 amendment). The desktop WebView cannot be scripted by a Chromium
//! extension, so the native host answers a strict HTTP/1.1 endpoint on
//! 127.0.0.1 that relays the versioned extension-import messages to the
//! WebView receiver and its replies back. The server owns no protocol state:
//! admission (origin, route, method, size, queue bounds) only; pairing-code
//! and offer admission stay in the shared core machine inside the WebView.

use serde_json::Value;
use std::collections::VecDeque;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tokio::io::{AsyncReadExt, AsyncWriteExt};
use tokio::net::{TcpListener, TcpStream};

const MAX_HEAD_BYTES: usize = 8 * 1024;
const MAX_HEADERS: usize = 32;
const MAX_LINE_BYTES: usize = 512;
/// One protocol chunk is at most 262,144 bytes base64 (349,526 characters)
/// plus its JSON envelope; anything larger is refused before reading.
const MAX_BODY_BYTES: usize = 512 * 1024;
const MAX_BASE64_CHUNK: usize = 350_000;
const MAX_INBOUND_MESSAGES: usize = 64;
const MAX_INBOUND_BYTES: usize = 2 * 1024 * 1024;
const MAX_OUTBOUND_MESSAGES: usize = 64;
const MAX_OUTBOUND_BYTES: usize = 256 * 1024;
const MAX_CONNECTIONS: usize = 8;
const MAX_ID_CHARS: usize = 64;
const POLL_WAIT: Duration = Duration::from_secs(20);
const HEAD_TIMEOUT: Duration = Duration::from_secs(10);
const BODY_TIMEOUT: Duration = Duration::from_secs(30);
const KINDS: [&str; 4] = ["offer", "chunk", "resume", "cancel"];

struct Queues {
    inbound: Mutex<VecDeque<Value>>,
    inbound_bytes: AtomicUsize,
    inbound_notify: tokio::sync::Notify,
    outbound: Mutex<VecDeque<Value>>,
    outbound_bytes: AtomicUsize,
    outbound_notify: tokio::sync::Notify,
}

/// A running extension relay bound to one host session.
pub struct Server {
    port: u16,
    queues: Arc<Queues>,
    stopped: Arc<AtomicBool>,
    connections: Arc<AtomicUsize>,
    accept_stop: Arc<tokio::sync::Notify>,
}

impl Server {
    /// Binds an ephemeral loopback port and starts serving.
    pub async fn start() -> std::io::Result<Arc<Server>> {
        let listener = TcpListener::bind(("127.0.0.1", 0)).await?;
        let port = listener.local_addr()?.port();
        let server = Arc::new(Server {
            port,
            queues: Arc::new(Queues {
                inbound: Mutex::new(VecDeque::new()),
                inbound_bytes: AtomicUsize::new(0),
                inbound_notify: tokio::sync::Notify::new(),
                outbound: Mutex::new(VecDeque::new()),
                outbound_bytes: AtomicUsize::new(0),
                outbound_notify: tokio::sync::Notify::new(),
            }),
            stopped: Arc::new(AtomicBool::new(false)),
            connections: Arc::new(AtomicUsize::new(0)),
            accept_stop: Arc::new(tokio::sync::Notify::new()),
        });
        let task = Arc::clone(&server);
        let accept_stop = Arc::clone(&server.accept_stop);
        tokio::spawn(async move {
            loop {
                let (stream, _) = tokio::select! {
                    _ = accept_stop.notified() => break,
                    accepted = listener.accept() => match accepted {
                        Ok(value) => value,
                        Err(_) => break,
                    },
                };
                if task.stopped.load(Ordering::SeqCst) {
                    break;
                }
                if task.connections.load(Ordering::SeqCst) >= MAX_CONNECTIONS {
                    let mut stream = stream;
                    let _ = write_response(&mut stream, 503, "Service Unavailable", None, b"{}", false).await;
                    continue;
                }
                task.connections.fetch_add(1, Ordering::SeqCst);
                let server = Arc::clone(&task);
                tokio::spawn(async move {
                    server.serve(stream).await;
                    server.connections.fetch_sub(1, Ordering::SeqCst);
                });
            }
        });
        Ok(server)
    }

    pub fn port(&self) -> u16 {
        self.port
    }

    pub fn origin(&self) -> String {
        format!("http://127.0.0.1:{}", self.port)
    }

    pub fn stopped(&self) -> bool {
        self.stopped.load(Ordering::SeqCst)
    }

    /// Stops the relay; in-flight polls answer 503 and the listening socket
    /// closes, so later connections are refused rather than left hanging.
    pub fn stop(&self) {
        self.stopped.store(true, Ordering::SeqCst);
        self.accept_stop.notify_waiters();
        self.queues.inbound_notify.notify_waiters();
        self.queues.outbound_notify.notify_waiters();
    }

    /// Messages received from the extension, waiting up to `wait_ms` for the
    /// first one. Drains at most the whole bounded queue.
    pub async fn take(&self, wait_ms: u64) -> Vec<Value> {
        let wait = Duration::from_millis(wait_ms.min(25_000));
        let deadline = tokio::time::Instant::now() + wait;
        loop {
            if let Some(messages) = self.drain_inbound() {
                return messages;
            }
            if self.stopped.load(Ordering::SeqCst) {
                return Vec::new();
            }
            let remaining = deadline.saturating_duration_since(tokio::time::Instant::now());
            if remaining.is_zero() {
                return Vec::new();
            }
            let notified = self.queues.inbound_notify.notified();
            if self.drain_inbound_marker() {
                // A message arrived between the check and arming the waiter.
                continue;
            }
            let _ = tokio::time::timeout(remaining, notified).await;
        }
    }

    fn drain_inbound_marker(&self) -> bool {
        !self.queues.inbound.lock().expect("inbound poisoned").is_empty()
    }

    fn drain_inbound(&self) -> Option<Vec<Value>> {
        let mut queue = self.queues.inbound.lock().expect("inbound poisoned");
        if queue.is_empty() {
            return None;
        }
        let messages: Vec<Value> = queue.drain(..).collect();
        drop(queue);
        let size: usize = messages.iter().map(|message| message_body_bytes(message)).sum();
        self.queues.inbound_bytes.fetch_sub(size, Ordering::SeqCst);
        Some(messages)
    }

    /// Queues a reply for the extension's next poll. Overbounded queues drop
    /// the oldest message rather than block the receiver: a stalled extension
    /// loses replies it did not poll for, and its transfer idles out.
    pub fn put(&self, message: Value) {
        if self.stopped.load(Ordering::SeqCst) || !message.is_object() {
            return;
        }
        let size = message_body_bytes(&message);
        let mut queue = self.queues.outbound.lock().expect("outbound poisoned");
        let mut bytes = self.queues.outbound_bytes.load(Ordering::SeqCst);
        while queue.len() >= MAX_OUTBOUND_MESSAGES || bytes + size > MAX_OUTBOUND_BYTES {
            match queue.pop_front() {
                Some(dropped) => {
                    bytes = bytes.saturating_sub(message_body_bytes(&dropped));
                }
                None => break,
            }
        }
        bytes += size;
        queue.push_back(message);
        drop(queue);
        self.queues.outbound_bytes.store(bytes, Ordering::SeqCst);
        self.queues.outbound_notify.notify_waiters();
    }

    async fn serve(self: &Arc<Self>, mut stream: TcpStream) {
        let (head, buffered) = match read_request(&mut stream).await {
            Ok(Some(value)) => value,
            _ => {
                let _ = write_response(&mut stream, 400, "Bad Request", None, b"{\"error\":\"malformed request\"}", false).await;
                return;
            }
        };
        let response = self.handle(&mut stream, &head, buffered).await;
        if let Some((status, reason, origin, body)) = response {
            let _ = write_response(&mut stream, status, reason, origin.as_deref(), &body, head.method == "OPTIONS").await;
        }
    }

    async fn handle(
        self: &Arc<Self>,
        stream: &mut TcpStream,
        head: &RequestHead,
        buffered: Vec<u8>,
    ) -> Option<(u16, &'static str, Option<String>, Vec<u8>)> {
        if self.stopped.load(Ordering::SeqCst) {
            return Some((503, "Service Unavailable", None, b"{\"error\":\"stopped\"}".to_vec()));
        }
        let origin = match head.origin() {
            Some(value) => value,
            None => {
                return Some((
                    403,
                    "Forbidden",
                    None,
                    b"{\"error\":\"extension origin required\"}".to_vec(),
                ))
            }
        };
        match (head.method.as_str(), head.path.as_str()) {
            ("OPTIONS", "/message") | ("OPTIONS", "/poll") => {
                Some((204, "No Content", Some(origin), Vec::new()))
            }
            ("POST", "/message") => {
                let body = match read_body(stream, head, buffered).await {
                    Ok(Some(body)) => body,
                    Ok(None) => {
                        return Some((
                            411,
                            "Length Required",
                            Some(origin),
                            b"{\"error\":\"content-length required\"}".to_vec(),
                        ))
                    }
                    Err(status) => {
                        let reason: &'static str = if status == 413 { "Payload Too Large" } else { "Bad Request" };
                        return Some((
                            status,
                            reason,
                            Some(origin),
                            format!("{{\"error\":{status}}}").into_bytes(),
                        ));
                    }
                };
                match admit_message(&body) {
                    Ok(message) => {
                        let size = message_body_bytes(&message);
                        let mut queue = self.queues.inbound.lock().expect("inbound poisoned");
                        let bytes = self.queues.inbound_bytes.load(Ordering::SeqCst);
                        if queue.len() >= MAX_INBOUND_MESSAGES || bytes + size > MAX_INBOUND_BYTES {
                            drop(queue);
                            return Some((
                                503,
                                "Service Unavailable",
                                Some(origin),
                                b"{\"error\":\"receiver backlogged\"}".to_vec(),
                            ));
                        }
                        queue.push_back(message);
                        drop(queue);
                        self.queues.inbound_bytes.fetch_add(size, Ordering::SeqCst);
                        self.queues.inbound_notify.notify_waiters();
                        Some((202, "Accepted", Some(origin), b"{\"ok\":true}".to_vec()))
                    }
                    Err(reason) => Some((400, "Bad Request", Some(origin), format!("{{\"error\":\"{reason}\"}}").into_bytes())),
                }
            }
            ("GET", "/poll") => {
                let deadline = tokio::time::Instant::now() + POLL_WAIT;
                let messages = loop {
                    {
                        let mut queue = self.queues.outbound.lock().expect("outbound poisoned");
                        if !queue.is_empty() {
                            let messages: Vec<Value> = queue.drain(..).collect();
                            drop(queue);
                            let size: usize = messages.iter().map(|message| message_body_bytes(message)).sum();
                            self.queues.outbound_bytes.fetch_sub(size, Ordering::SeqCst);
                            break messages;
                        }
                    }
                    if self.stopped.load(Ordering::SeqCst) {
                        return Some((503, "Service Unavailable", Some(origin), b"{\"error\":\"stopped\"}".to_vec()));
                    }
                    let remaining = deadline.saturating_duration_since(tokio::time::Instant::now());
                    if remaining.is_zero() {
                        break Vec::new();
                    }
                    let notified = self.queues.outbound_notify.notified();
                    {
                        let queue = self.queues.outbound.lock().expect("outbound poisoned");
                        if !queue.is_empty() {
                            continue;
                        }
                    }
                    let _ = tokio::time::timeout(remaining, notified).await;
                };
                Some((200, "OK", Some(origin), serde_json::to_vec(&messages).unwrap_or_else(|_| b"[]".to_vec())))
            }
            _ => Some((404, "Not Found", Some(origin), b"{\"error\":\"unknown route\"}".to_vec())),
        }
    }
}

fn message_body_bytes(message: &Value) -> usize {
    serde_json::to_vec(message).map(|bytes| bytes.len()).unwrap_or(0)
}

struct RequestHead {
    method: String,
    path: String,
    headers: Vec<(String, String)>,
}

impl RequestHead {
    fn header(&self, name: &str) -> Option<&str> {
        self.headers
            .iter()
            .find(|(key, _)| key.eq_ignore_ascii_case(name))
            .map(|(_, value)| value.as_str())
    }
    fn origin(&self) -> Option<String> {
        let origin = self.header("origin")?;
        extension_origin(origin).then(|| origin.to_string())
    }
    fn content_length(&self) -> Option<Result<usize, ()>> {
        if self.header("transfer-encoding").is_some() {
            return Some(Err(()));
        }
        self.header("content-length")
            .map(|value| value.trim().parse::<usize>().map_err(|_| ()))
    }
}

/// Chromium extension IDs are 32 characters from `a`–`p`; Firefox extension
/// host identifiers are UUIDs. Ordinary web origins are refused outright so a
/// visited page cannot even offer a transfer.
fn extension_origin(origin: &str) -> bool {
    let (scheme, rest) = match origin.split_once("://") {
        Some(value) => value,
        None => return false,
    };
    match scheme {
        "chrome-extension" => {
            rest.len() == 32 && rest.bytes().all(|byte| matches!(byte, b'a'..=b'p'))
        }
        "moz-extension" => {
            uuid::Uuid::parse_str(rest).is_ok()
        }
        _ => false,
    }
}

/// Reads one request: the head (request line and headers) within its bounds,
/// plus any body bytes that arrived in the same segments. The head is parsed
/// from the first segment; leftover bytes belong to the body.
async fn read_request(stream: &mut TcpStream) -> std::io::Result<Option<(RequestHead, Vec<u8>)>> {
    let mut buffer = Vec::with_capacity(512);
    let mut chunk = [0u8; 1024];
    loop {
        if buffer.len() > MAX_HEAD_BYTES + MAX_BODY_BYTES {
            return Ok(None);
        }
        let read = tokio::time::timeout(HEAD_TIMEOUT, stream.read(&mut chunk)).await??;
        if read == 0 {
            return Ok(None);
        }
        buffer.extend_from_slice(&chunk[..read]);
        if let Some(position) = find_head_end(&buffer) {
            if position + 4 > buffer.len() {
                continue;
            }
            let head = parse_head(&buffer[..position])?;
            let leftover = buffer[position + 4..].to_vec();
            return Ok(Some((head, leftover)));
        }
    }
}

fn find_head_end(buffer: &[u8]) -> Option<usize> {
    buffer.windows(4).position(|window| window == b"\r\n\r\n")
}

fn parse_head(head: &[u8]) -> std::io::Result<RequestHead> {
    let text = std::str::from_utf8(head).map_err(|_| bad_request())?;
    let mut lines = text.split("\r\n");
    let request_line = lines.next().ok_or_else(bad_request)?;
    if request_line.len() > MAX_LINE_BYTES {
        return Err(bad_request());
    }
    let mut parts = request_line.split(' ');
    let method = parts.next().unwrap_or_default().to_string();
    let path = parts.next().unwrap_or_default().to_string();
    let version = parts.next().unwrap_or_default();
    if method.is_empty() || path.is_empty() || version != "HTTP/1.1" || parts.next().is_some() {
        return Err(bad_request());
    }
    let mut headers = Vec::new();
    for line in lines {
        if line.is_empty() {
            continue;
        }
        if line.len() > MAX_LINE_BYTES || headers.len() >= MAX_HEADERS {
            return Err(bad_request());
        }
        let (name, value) = line.split_once(':').ok_or_else(bad_request)?;
        if name.is_empty() || name.len() > 64 || value.trim().len() > MAX_LINE_BYTES {
            return Err(bad_request());
        }
        headers.push((name.to_string(), value.trim().to_string()));
    }
    Ok(RequestHead { method, path, headers })
}

fn bad_request() -> std::io::Error {
    std::io::Error::new(std::io::ErrorKind::InvalidData, "malformed request head")
}

/// Reads the declared body, consuming any bytes that arrived with the head;
/// `Ok(None)` means no Content-Length was supplied.
async fn read_body(stream: &mut TcpStream, head: &RequestHead, buffered: Vec<u8>) -> Result<Option<Vec<u8>>, u16> {
    let length = match head.content_length() {
        Some(Ok(length)) => length,
        Some(Err(())) => return Err(400),
        None => return Ok(None),
    };
    if length > MAX_BODY_BYTES {
        return Err(413);
    }
    if buffered.len() > length {
        return Err(400);
    }
    let filled = buffered.len();
    let mut body = buffered;
    body.resize(length, 0);
    let remaining = &mut body[filled..];
    let mut offset = 0;
    while offset < remaining.len() {
        let read = tokio::time::timeout(BODY_TIMEOUT, stream.read(&mut remaining[offset..]))
            .await
            .map_err(|_| 400u16)?
            .map_err(|_| 400u16)?;
        if read == 0 {
            return Err(400);
        }
        offset += read;
    }
    Ok(Some(body))
}

/// Shape admission only: the shared core machine revalidates every field.
fn admit_message(body: &[u8]) -> Result<Value, &'static str> {
    let message: Value = serde_json::from_slice(body).map_err(|_| "invalid json")?;
    let object = message.as_object().ok_or("not an object")?;
    if object.get("channel").and_then(Value::as_str) != Some("quixi-extension-import") {
        return Err("wrong channel");
    }
    if object.get("version").and_then(Value::as_i64) != Some(1) {
        return Err("wrong version");
    }
    let kind = object.get("kind").and_then(Value::as_str).ok_or("missing kind")?;
    if !KINDS.contains(&kind) {
        return Err("unknown kind");
    }
    let offer = object.get("offerId").and_then(Value::as_str).ok_or("missing offerId")?;
    if offer.is_empty() || offer.len() > MAX_ID_CHARS {
        return Err("invalid offerId");
    }
    if let Some(code) = object.get("pairingCode") {
        let code = code.as_str().ok_or("invalid pairingCode")?;
        if code.is_empty() || code.len() > 16 || !code.bytes().all(|byte| byte.is_ascii_digit()) {
            return Err("invalid pairingCode");
        }
    }
    if let Some(bytes) = object.get("bytesBase64") {
        let bytes = bytes.as_str().ok_or("invalid bytesBase64")?;
        if bytes.is_empty() || bytes.len() > MAX_BASE64_CHUNK {
            return Err("invalid bytesBase64");
        }
    }
    if let Some(sequence) = object.get("sequence") {
        if sequence.as_u64().is_none() {
            return Err("invalid sequence");
        }
    }
    if let Some(offset) = object.get("offset") {
        if offset.as_u64().is_none() {
            return Err("invalid offset");
        }
    }
    Ok(message)
}


async fn write_response(
    stream: &mut TcpStream,
    status: u16,
    reason: &'static str,
    origin: Option<&str>,
    body: &[u8],
    preflight: bool,
) -> std::io::Result<()> {
    let mut response = format!("HTTP/1.1 {status} {reason}\r\n");
    if status != 204 {
        response.push_str("Content-Type: application/json\r\n");
        response.push_str(&format!("Content-Length: {}\r\n", body.len()));
    }
    if let Some(origin) = origin {
        response.push_str(&format!("Access-Control-Allow-Origin: {origin}\r\n"));
        if preflight {
            response.push_str("Access-Control-Allow-Methods: GET, POST, OPTIONS\r\n");
            response.push_str("Access-Control-Allow-Headers: content-type\r\n");
            response.push_str("Access-Control-Max-Age: 600\r\n");
        }
    }
    response.push_str("Connection: close\r\n\r\n");
    stream.write_all(response.as_bytes()).await?;
    if status != 204 {
        stream.write_all(body).await?;
    }
    stream.shutdown().await
}

#[cfg(test)]
mod tests {
    use super::*;

    async fn connect(port: u16) -> tokio::net::TcpStream {
        tokio::time::timeout(Duration::from_secs(5), TcpStream::connect(("127.0.0.1", port)))
            .await
            .expect("connect within deadline")
            .expect("connect")
    }

    async fn exchange_within(port: u16, request: &str, seconds: u64) -> Option<(u16, Vec<(String, String)>, String)> {
        let mut stream = connect(port).await;
        stream.write_all(request.as_bytes()).await.expect("write request");
        let mut buffer = Vec::new();
        let mut chunk = [0u8; 4096];
        loop {
            let read = match tokio::time::timeout(Duration::from_secs(seconds), stream.read(&mut chunk)).await {
                Ok(Ok(read)) => read,
                Ok(Err(_)) | Err(_) => break,
            };
            if read == 0 {
                break;
            }
            buffer.extend_from_slice(&chunk[..read]);
        }
        let text = String::from_utf8_lossy(&buffer).to_string();
        let mut parts = text.splitn(2, "\r\n\r\n");
        let status_line = parts.next().unwrap_or_default().to_string();
        let body = parts.next().unwrap_or_default().to_string();
        let status: u16 = status_line.split(' ').nth(1).unwrap_or("0").parse().unwrap_or(0);
        let headers: Vec<(String, String)> = status_line
            .lines()
            .skip(1)
            .filter_map(|line| line.split_once(':'))
            .map(|(name, value)| (name.trim().to_string(), value.trim().to_string()))
            .collect();
        Some((status, headers, body))
    }

    async fn exchange(port: u16, request: &str) -> (u16, Vec<(String, String)>, String) {
        exchange_within(port, request, 5).await.expect("server answers within the deadline")
    }

    const ORIGIN: &str = "chrome-extension://abcdefghijklmnopabcdefghijklmnop";
    fn offer_request(origin: &str, code: &str) -> String {
        let body = format!(
            "{{\"channel\":\"quixi-extension-import\",\"version\":1,\"kind\":\"offer\",\"offerId\":\"{}\",\"pairingCode\":\"{code}\",\"bundle\":{{}}}}",
            uuid::Uuid::new_v4()
        );
        format!(
            "POST /message HTTP/1.1\r\nHost: 127.0.0.1\r\nOrigin: {origin}\r\nContent-Type: application/json\r\nContent-Length: {}\r\n\r\n{body}",
            body.len()
        )
    }

    #[tokio::test]
    async fn loopback_server_admits_valid_extension_origin_and_queues_message() {
        let server = Server::start().await.expect("server starts");
        let (status, _, body) = exchange(server.port(), &offer_request(ORIGIN, "123456")).await;
        assert_eq!(status, 202, "body: {body}");
        let messages = server.take(0).await;
        assert_eq!(messages.len(), 1);
        assert_eq!(messages[0]["kind"], "offer");
        server.stop();
    }

    #[tokio::test]
    async fn web_origins_and_missing_origin_are_refused_without_cors() {
        let server = Server::start().await.expect("server starts");
        for origin in ["https://chatgpt.com", "http://127.0.0.1:4301", "null", "chrome-extension://short"] {
            let (status, headers, _) = exchange(server.port(), &offer_request(origin, "123456")).await;
            assert_eq!(status, 403, "origin {origin} must be refused");
            assert!(headers.iter().all(|(name, _)| !name.eq_ignore_ascii_case("access-control-allow-origin")));
        }
        let request = offer_request(ORIGIN, "123456").replace(&format!("Origin: {ORIGIN}\r\n"), "");
        let (status, _, _) = exchange(server.port(), &request).await;
        assert_eq!(status, 403);
        assert!(server.take(0).await.is_empty());
        server.stop();
    }

    #[tokio::test]
    async fn firefox_extension_origins_are_admitted() {
        let server = Server::start().await.expect("server starts");
        let origin = format!("moz-extension://{}", uuid::Uuid::new_v4());
        let (status, _, _) = exchange(server.port(), &offer_request(&origin, "000000")).await;
        assert_eq!(status, 202);
        server.stop();
    }

    #[tokio::test]
    async fn unknown_routes_and_methods_are_refused() {
        let server = Server::start().await.expect("server starts");
        let base = format!("GET /nope HTTP/1.1\r\nHost: h\r\nOrigin: {ORIGIN}\r\n\r\n");
        assert_eq!(exchange(server.port(), &base).await.0, 404);
        let base = format!("DELETE /message HTTP/1.1\r\nHost: h\r\nOrigin: {ORIGIN}\r\n\r\n");
        assert_eq!(exchange(server.port(), &base).await.0, 404);
        let base = format!("POST /poll HTTP/1.1\r\nHost: h\r\nOrigin: {ORIGIN}\r\nContent-Length: 0\r\n\r\n");
        assert_eq!(exchange(server.port(), &base).await.0, 404);
        server.stop();
    }

    #[tokio::test]
    async fn preflight_answers_cors_for_extension_origin_only() {
        let server = Server::start().await.expect("server starts");
        let request = format!("OPTIONS /message HTTP/1.1\r\nHost: h\r\nOrigin: {ORIGIN}\r\nAccess-Control-Request-Method: POST\r\n\r\n");
        let (status, headers, _) = exchange(server.port(), &request).await;
        assert_eq!(status, 204);
        let header = |name: &str| headers.iter().find(|(key, _)| key.eq_ignore_ascii_case(name)).map(|(_, value)| value.clone());
        assert_eq!(header("access-control-allow-origin").as_deref(), Some(ORIGIN));
        assert_eq!(header("access-control-allow-methods").as_deref(), Some("GET, POST, OPTIONS"));
        assert_eq!(header("access-control-allow-headers").as_deref(), Some("content-type"));
        let request = "OPTIONS /message HTTP/1.1\r\nHost: h\r\nOrigin: https://chatgpt.com\r\n\r\n".to_string();
        assert_eq!(exchange(server.port(), &request).await.0, 403);
        server.stop();
    }

    #[tokio::test]
    async fn oversized_and_unchunked_bodies_are_refused_before_reading() {
        let server = Server::start().await.expect("server starts");
        let request = format!("POST /message HTTP/1.1\r\nHost: h\r\nOrigin: {ORIGIN}\r\nContent-Length: {}\r\n\r\n", MAX_BODY_BYTES + 1);
        assert_eq!(exchange(server.port(), &request).await.0, 413);
        let request = format!("POST /message HTTP/1.1\r\nHost: h\r\nOrigin: {ORIGIN}\r\nTransfer-Encoding: chunked\r\n\r\n0\r\n\r\n");
        assert_eq!(exchange(server.port(), &request).await.0, 400);
        let request = format!("POST /message HTTP/1.1\r\nHost: h\r\nOrigin: {ORIGIN}\r\n\r\n");
        assert_eq!(exchange(server.port(), &request).await.0, 411);
        server.stop();
    }

    #[tokio::test]
    async fn malformed_and_foreign_protocol_bodies_are_refused() {
        let server = Server::start().await.expect("server starts");
        let base = |body: String| {
            format!("POST /message HTTP/1.1\r\nHost: h\r\nOrigin: {ORIGIN}\r\nContent-Type: application/json\r\nContent-Length: {}\r\n\r\n{body}", body.len())
        };
        let cases = [
            "not json",
            "{\"channel\":\"other\",\"version\":1,\"kind\":\"offer\",\"offerId\":\"x\"}",
            "{\"channel\":\"quixi-extension-import\",\"version\":2,\"kind\":\"offer\",\"offerId\":\"x\"}",
            "{\"channel\":\"quixi-extension-import\",\"version\":1,\"kind\":\"imported\",\"offerId\":\"x\"}",
            "{\"channel\":\"quixi-extension-import\",\"version\":1,\"kind\":\"offer\",\"offerId\":\"x\",\"pairingCode\":\"12a456\"}",
        ];
        for body in cases {
            let request = base(body.to_string());
            assert_eq!(exchange(server.port(), &request).await.0, 400, "body: {body}");
        }
        server.stop();
    }

    #[tokio::test]
    async fn poll_returns_queued_replies_and_empty_on_timeout() {
        let server = Server::start().await.expect("server starts");
        server.put(serde_json::json!({"channel":"quixi-extension-import","version":1,"kind":"rejected","offerId":"x","reason":"no match"}));
        let request = format!("GET /poll HTTP/1.1\r\nHost: h\r\nOrigin: {ORIGIN}\r\n\r\n");
        let (status, headers, body) = exchange(server.port(), &request).await;
        assert_eq!(status, 200);
        assert_eq!(headers.iter().find(|(name, _)| name.eq_ignore_ascii_case("access-control-allow-origin")).map(|(_, value)| value.as_str()), Some(ORIGIN));
        let replies: Vec<Value> = serde_json::from_str(&body).expect("array body");
        assert_eq!(replies.len(), 1);
        assert_eq!(replies[0]["kind"], "rejected");
        let started = std::time::Instant::now();
        let (status, _, body) = exchange_within(server.port(), &request, 25).await.expect("empty poll answers");
        assert_eq!(status, 200);
        assert_eq!(body, "[]");
        assert!(started.elapsed() >= Duration::from_secs(19), "empty poll honors the server-side wait");
        server.stop();
    }

    #[tokio::test]
    async fn inbound_backlog_refuses_instead_of_growing() {
        let server = Server::start().await.expect("server starts");
        for _ in 0..MAX_INBOUND_MESSAGES {
            let (status, _, _) = exchange(server.port(), &offer_request(ORIGIN, "123456")).await;
            assert_eq!(status, 202);
        }
        let (status, _, _) = exchange(server.port(), &offer_request(ORIGIN, "123456")).await;
        assert_eq!(status, 503);
        server.stop();
    }

    #[tokio::test]
    async fn stop_refuses_further_use() {
        let server = Server::start().await.expect("server starts");
        server.stop();
        tokio::time::sleep(Duration::from_millis(50)).await;
        let request = format!("GET /poll HTTP/1.1\r\nHost: h\r\nOrigin: {ORIGIN}\r\n\r\n");
        match exchange_within(server.port(), &request, 2).await {
            // Status 0 is a connection reset while the socket closes.
            Some((0, _, _)) | None => {}
            Some((status, _, _)) => assert_eq!(status, 503, "a served request after stop must be refused"),
        }
        assert!(server.take(0).await.is_empty(), "take after stop drains nothing");
    }

    #[tokio::test]
    async fn take_waits_for_a_message_then_drains() {
        let server = Server::start().await.expect("server starts");
        let task = {
            let server = Arc::clone(&server);
            tokio::spawn(async move { server.take(2_000).await })
        };
        tokio::time::sleep(Duration::from_millis(50)).await;
        let (status, _, _) = exchange(server.port(), &offer_request(ORIGIN, "123456")).await;
        assert_eq!(status, 202);
        let messages = tokio::time::timeout(Duration::from_secs(2), task).await.expect("take returns").expect("task joins");
        assert_eq!(messages.len(), 1);
        assert!(server.take(0).await.is_empty());
        server.stop();
    }
}
