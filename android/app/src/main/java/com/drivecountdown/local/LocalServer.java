package com.drivecountdown.local;

import java.io.ByteArrayOutputStream;
import java.io.Closeable;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HashMap;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

final class LocalServer implements Closeable {
    interface Storage {
        byte[] read() throws IOException;
        String write(byte[] data, String expectedVersion) throws IOException, ConflictException;
        byte[] asset(String name) throws IOException;
    }

    static final class ConflictException extends Exception {}

    static final int PORT = 8765;
    private static final int MAX_BODY = 2 * 1024 * 1024;
    private static final String HOST = "127.0.0.1:" + PORT;
    private final String token;
    private final Storage storage;
    private final ServerSocket server;
    private final ExecutorService workers = Executors.newFixedThreadPool(4);

    LocalServer(String token, Storage storage) throws IOException {
        this.token = token;
        this.storage = storage;
        server = new ServerSocket(PORT, 16, InetAddress.getByName("127.0.0.1"));
    }

    void start() {
        Thread listener = new Thread(() -> {
            while (!server.isClosed()) {
                try {
                    Socket socket = server.accept();
                    workers.execute(() -> handle(socket));
                } catch (IOException e) {
                    if (!server.isClosed()) {
                        android.util.Log.e("DriveCountdown", "Local server failed", e);
                    }
                }
            }
        }, "drive-listener");
        listener.start();
    }

    private void handle(Socket socket) {
        try (Socket client = socket) {
            client.setSoTimeout(5000);
            InputStream in = client.getInputStream();
            OutputStream out = client.getOutputStream();
            String request = readLine(in);
            if (request == null) return;
            String[] parts = request.split(" ");
            if (parts.length != 3) {
                respond(out, 400, "text/plain", bytes("Invalid request"));
                return;
            }
            Map<String, String> headers = new HashMap<>();
            int headerBytes = 0;
            for (;;) {
                String line = readLine(in);
                if (line == null) return;
                headerBytes += line.length();
                if (headerBytes > 16384) {
                    respond(out, 400, "text/plain", bytes("Headers too large"));
                    return;
                }
                if (line.isEmpty()) break;
                int colon = line.indexOf(':');
                if (colon < 1) {
                    respond(out, 400, "text/plain", bytes("Invalid header"));
                    return;
                }
                headers.put(line.substring(0, colon).toLowerCase(java.util.Locale.ROOT),
                        line.substring(colon + 1).trim());
            }
            String origin = headers.get("origin");
            if (!HOST.equals(headers.get("host"))
                    || (origin != null && !("http://" + HOST).equals(origin))) {
                respond(out, 403, "text/plain", bytes("Forbidden"));
                return;
            }
            String method = parts[0];
            String path = parts[1];
            if ("/api/state".equals(path)) {
                byte[] supplied = bytes(headers.getOrDefault("x-drive-token", ""));
                if (!MessageDigest.isEqual(bytes(token), supplied)) {
                    respond(out, 403, "text/plain", bytes("Forbidden"));
                } else if ("GET".equals(method)) {
                    byte[] data = storage.read();
                    respond(out, data == null ? 204 : 200, "application/json",
                            data == null ? new byte[0] : data, version(data));
                } else if ("PUT".equals(method)) {
                    if (headers.containsKey("transfer-encoding")) {
                        respond(out, 400, "text/plain", bytes("Unsupported encoding"));
                        return;
                    }
                    int length;
                    try {
                        length = Integer.parseInt(headers.getOrDefault("content-length", "-1"));
                    } catch (NumberFormatException e) {
                        length = -1;
                    }
                    if (length < 1 || length > MAX_BODY) {
                        respond(out, 413, "text/plain", bytes("Invalid data size"));
                        return;
                    }
                    byte[] body = new byte[length];
                    int offset = 0;
                    while (offset < length) {
                        int count = in.read(body, offset, length - offset);
                        if (count < 0) throw new IOException("Incomplete request");
                        offset += count;
                    }
                    try {
                        String version = storage.write(body, headers.get("x-state-version"));
                        respond(out, 204, "text/plain", new byte[0], version);
                    } catch (ConflictException e) {
                        respond(out, 409, "text/plain", bytes("Data changed"));
                    }
                } else {
                    respond(out, 405, "text/plain", bytes("Method not allowed"));
                }
                return;
            }
            String asset = "/".equals(path) ? "index.html" : path.substring(1);
            if (!"GET".equals(method) || !asset.matches(
                    "index\\.html|app\\.js|manifest\\.json|sw\\.js|icon-192\\.png|icon-512\\.png")) {
                respond(out, 404, "text/plain", bytes("Not found"));
                return;
            }
            String type = asset.endsWith(".html") ? "text/html; charset=utf-8"
                    : asset.endsWith(".js") ? "text/javascript; charset=utf-8"
                    : asset.endsWith(".json") ? "application/json"
                    : "image/png";
            respond(out, 200, type, storage.asset(asset));
        } catch (IOException | RuntimeException e) {
            android.util.Log.e("DriveCountdown", "Local request failed", e);
        }
    }

    private static String readLine(InputStream in) throws IOException {
        ByteArrayOutputStream line = new ByteArrayOutputStream();
        int value;
        while ((value = in.read()) != -1) {
            if (value == '\n') {
                byte[] result = line.toByteArray();
                int length = result.length;
                if (length > 0 && result[length - 1] == '\r') length--;
                return new String(result, 0, length, StandardCharsets.ISO_8859_1);
            }
            if (line.size() >= 8192) throw new IOException("Line too long");
            line.write(value);
        }
        return null;
    }

    private static void respond(OutputStream out, int code, String type, byte[] body) throws IOException {
        respond(out, code, type, body, null);
    }

    private static void respond(OutputStream out, int code, String type, byte[] body, String version) throws IOException {
        String header = "HTTP/1.1 " + code + " " + reason(code) + "\r\n"
                + "Content-Type: " + type + "\r\nContent-Length: " + body.length + "\r\n"
                + (version == null ? "" : "X-State-Version: " + version + "\r\n")
                + "Cache-Control: no-store\r\nX-Content-Type-Options: nosniff\r\n"
                + "Content-Security-Policy: default-src 'self'; style-src 'self' 'unsafe-inline'; "
                + "object-src 'none'; base-uri 'none'; frame-ancestors 'none'\r\n"
                + "Connection: close\r\n\r\n";
        out.write(bytes(header));
        out.write(body);
        out.flush();
    }

    private static String reason(int code) {
        switch (code) {
            case 200: return "OK";
            case 204: return "No Content";
            case 400: return "Bad Request";
            case 403: return "Forbidden";
            case 404: return "Not Found";
            case 405: return "Method Not Allowed";
            case 409: return "Conflict";
            case 413: return "Payload Too Large";
            default: return "Error";
        }
    }

    private static byte[] bytes(String value) {
        return value.getBytes(StandardCharsets.UTF_8);
    }

    static String version(byte[] data) {
        if (data == null) return "missing";
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256").digest(data);
            StringBuilder result = new StringBuilder();
            for (byte b : digest) result.append(String.format(java.util.Locale.ROOT, "%02x", b & 0xff));
            return result.toString();
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException("SHA-256 is unavailable", e);
        }
    }

    @Override public void close() throws IOException {
        server.close();
        workers.shutdownNow();
    }
}
