package com.drivecountdown.local;

import java.io.IOException;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;

public final class LocalServerTest {
    private static final String TOKEN = "test-token";
    private static final String BASE = "http://127.0.0.1:8765";

    private static final class MemoryStorage implements LocalServer.Storage {
        private byte[] data;
        private final boolean browserAssets;

        MemoryStorage(boolean browserAssets) {
            this.browserAssets = browserAssets;
        }

        @Override public synchronized byte[] read() {
            return data == null ? null : data.clone();
        }

        @Override public synchronized String write(byte[] value, String expected)
                throws LocalServer.ConflictException {
            if (!LocalServer.version(data).equals(expected)) throw new LocalServer.ConflictException();
            data = value.clone();
            return LocalServer.version(data);
        }

        @Override public byte[] asset(String name) throws IOException {
            if (browserAssets) return java.nio.file.Files.readAllBytes(java.nio.file.Path.of(name));
            return name.getBytes(StandardCharsets.UTF_8);
        }
    }

    private static HttpURLConnection request(String method, String path, String token,
            String version, String origin, byte[] body) throws IOException {
        HttpURLConnection conn = (HttpURLConnection) new URL(BASE + path).openConnection();
        conn.setRequestMethod(method);
        conn.setConnectTimeout(2000);
        conn.setReadTimeout(2000);
        if (token != null) conn.setRequestProperty("X-Drive-Token", token);
        if (version != null) conn.setRequestProperty("X-State-Version", version);
        if (origin != null) conn.setRequestProperty("Origin", origin);
        if (body != null) {
            conn.setDoOutput(true);
            conn.setFixedLengthStreamingMode(body.length);
            try (java.io.OutputStream out = conn.getOutputStream()) {
                out.write(body);
            }
        }
        return conn;
    }

    private static void check(boolean condition, String message) {
        if (!condition) throw new AssertionError(message);
    }

    public static void main(String[] args) throws Exception {
        System.setProperty("sun.net.http.allowRestrictedHeaders", "true");
        MemoryStorage storage = new MemoryStorage(args.length > 0 && args[0].equals("--browser"));
        try (LocalServer server = new LocalServer(TOKEN, storage)) {
            server.start();
            if (storage.browserAssets) {
                System.out.println("Browser test server ready");
                Thread.currentThread().join();
                return;
            }
            check(request("GET", "/api/state", null, null, null, null).getResponseCode() == 403,
                    "State must require the token");
            check(request("GET", "/api/state", TOKEN, null, "https://example.com", null)
                    .getResponseCode() == 403, "Cross-origin access must be rejected");
            HttpURLConnection empty = request("GET", "/api/state", TOKEN, null, null, null);
            check(empty.getResponseCode() == 204, "New storage must be empty");
            String initial = empty.getHeaderField("X-State-Version");
            check("missing".equals(initial), "Missing state needs a revision");
            byte[] data = "{\"entries\":[]}".getBytes(StandardCharsets.UTF_8);
            HttpURLConnection saved = request("PUT", "/api/state", TOKEN, initial, null, data);
            check(saved.getResponseCode() == 204, "Saving must succeed");
            String current = saved.getHeaderField("X-State-Version");
            check(current != null && !current.equals(initial), "Saving must change the revision");
            HttpURLConnection loaded = request("GET", "/api/state", TOKEN, null, null, null);
            check(loaded.getResponseCode() == 200, "Saved state must be readable");
            check(Arrays.equals(data, loaded.getInputStream().readAllBytes()), "Saved data must match");
            check(current.equals(loaded.getHeaderField("X-State-Version")), "Revision must match");
            check(request("PUT", "/api/state", TOKEN, initial, null, "{}".getBytes(StandardCharsets.UTF_8))
                    .getResponseCode() == 409, "Stale writes must be rejected");
            check(Arrays.equals(data, storage.read()), "Rejected writes must not change data");
            check(request("GET", "/../earnings.json", TOKEN, null, null, null).getResponseCode() == 404,
                    "Private files must not be served");
            check(request("GET", "/", null, null, null, null).getResponseCode() == 200,
                    "The browser page must be served");
        }
        System.out.println("Local server integration checks passed.");
    }
}
