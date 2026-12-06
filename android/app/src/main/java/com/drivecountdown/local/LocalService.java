package com.drivecountdown.local;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.os.Binder;
import android.os.IBinder;
import android.util.AtomicFile;
import android.util.Log;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.security.SecureRandom;

public final class LocalService extends Service {
    private static final String CHANNEL = "local_service";
    private final IBinder binder = new LocalBinder();
    private LocalServer server;
    private String token;
    private String error;

    public final class LocalBinder extends Binder {
        LocalService service() { return LocalService.this; }
    }

    @Override public void onCreate() {
        super.onCreate();
        NotificationManager manager = getSystemService(NotificationManager.class);
        manager.createNotificationChannel(new NotificationChannel(
                CHANNEL, "Local app service", NotificationManager.IMPORTANCE_LOW));
        Intent launch = new Intent(this, MainActivity.class);
        PendingIntent open = PendingIntent.getActivity(this, 0, launch,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Notification notification = new Notification.Builder(this, CHANNEL)
                .setSmallIcon(android.R.drawable.ic_menu_mylocation)
                .setContentTitle("Drive Countdown is running")
                .setContentText("Tap to open or stop the local service")
                .setContentIntent(open)
                .setOngoing(true)
                .build();
        startForeground(1, notification);
        try {
            byte[] random = new byte[32];
            new SecureRandom().nextBytes(random);
            StringBuilder result = new StringBuilder();
            for (byte b : random) result.append(String.format(java.util.Locale.ROOT, "%02x", b & 0xff));
            token = result.toString();
            AtomicFile file = new AtomicFile(new File(getFilesDir(), "earnings.json"));
            server = new LocalServer(token, new LocalServer.Storage() {
                @Override public synchronized byte[] read() throws IOException {
                    File backup = new File(file.getBaseFile().getPath() + ".bak");
                    if (!file.getBaseFile().exists() && !backup.exists()) return null;
                    return file.readFully();
                }

                @Override public synchronized String write(byte[] data, String expectedVersion)
                        throws IOException, LocalServer.ConflictException {
                    if (!LocalServer.version(read()).equals(expectedVersion)) {
                        throw new LocalServer.ConflictException();
                    }
                    try {
                        new JSONObject(new String(data, StandardCharsets.UTF_8));
                    } catch (JSONException e) {
                        throw new IOException("Invalid state", e);
                    }
                    FileOutputStream stream = file.startWrite();
                    try {
                        stream.write(data);
                        file.finishWrite(stream);
                    } catch (IOException e) {
                        file.failWrite(stream);
                        throw e;
                    }
                    return LocalServer.version(data);
                }

                @Override public byte[] asset(String name) throws IOException {
                    try (InputStream input = getAssets().open(name);
                         ByteArrayOutputStream output = new ByteArrayOutputStream()) {
                        byte[] buffer = new byte[8192];
                        int count;
                        while ((count = input.read(buffer)) != -1) output.write(buffer, 0, count);
                        return output.toByteArray();
                    }
                }
            });
            server.start();
        } catch (IOException | RuntimeException e) {
            Log.e("DriveCountdown", "Could not start local service", e);
            error = "Could not start the local service. Port 8765 may already be in use.";
        }
    }

    String getUrl() {
        return server == null ? null : "http://127.0.0.1:" + LocalServer.PORT + "/#local=" + token;
    }

    String getError() { return error; }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        return START_NOT_STICKY;
    }

    @Override public IBinder onBind(Intent intent) { return binder; }

    @Override public void onDestroy() {
        if (server != null) {
            try {
                server.close();
            } catch (IOException e) {
                Log.e("DriveCountdown", "Could not stop local service", e);
            }
        }
        super.onDestroy();
    }
}
