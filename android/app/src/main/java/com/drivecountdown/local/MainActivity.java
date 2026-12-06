package com.drivecountdown.local;

import android.Manifest;
import android.app.Activity;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.ServiceConnection;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.IBinder;
import android.view.Gravity;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

public final class MainActivity extends Activity {
    private LocalService service;
    private boolean bound;
    private boolean openWhenReady;
    private TextView status;

    private final ServiceConnection connection = new ServiceConnection() {
        @Override public void onServiceConnected(ComponentName name, IBinder binder) {
            service = ((LocalService.LocalBinder) binder).service();
            status.setText(service.getError() == null
                    ? "The local service is running. Use the browser only while parked."
                    : service.getError());
            if (openWhenReady) {
                openWhenReady = false;
                openBrowser();
            }
        }

        @Override public void onServiceDisconnected(ComponentName name) {
            service = null;
            status.setText("The local service stopped. Open the app again to restart it.");
        }
    };

    @Override public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        LinearLayout layout = new LinearLayout(this);
        layout.setOrientation(LinearLayout.VERTICAL);
        layout.setPadding(32, 48, 32, 32);
        layout.setGravity(Gravity.CENTER_HORIZONTAL);
        TextView title = new TextView(this);
        title.setText("Drive Countdown");
        title.setTextSize(26);
        layout.addView(title);
        status = new TextView(this);
        status.setText("Starting the local service...");
        status.setPadding(0, 24, 0, 24);
        layout.addView(status);
        Button open = new Button(this);
        open.setText("Open in browser");
        open.setOnClickListener(v -> {
            if (service == null) {
                startLocalService();
                openWhenReady = true;
            } else openBrowser();
        });
        layout.addView(open);
        Button stop = new Button(this);
        stop.setText("Stop local service");
        stop.setOnClickListener(v -> {
            if (bound) {
                unbindService(connection);
                bound = false;
            }
            service = null;
            stopService(new Intent(this, LocalService.class));
            status.setText("Stopped. Open the browser from this screen to start again.");
        });
        layout.addView(stop);
        setContentView(layout);
        openWhenReady = savedInstanceState == null;
        if (Build.VERSION.SDK_INT >= 33
                && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, 1);
        } else {
            startLocalService();
        }
    }

    @Override public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(requestCode, permissions, results);
        if (requestCode == 1) startLocalService();
    }

    private void startLocalService() {
        if (bound) return;
        Intent intent = new Intent(this, LocalService.class);
        try {
            startForegroundService(intent);
            bound = bindService(intent, connection, Context.BIND_AUTO_CREATE);
            if (!bound) status.setText("Could not connect to the local service.");
        } catch (RuntimeException e) {
            status.setText("Could not start the local service: " + e.getMessage());
        }
    }

    private void openBrowser() {
        String url = service.getUrl();
        if (url == null) {
            status.setText(service.getError());
            return;
        }
        Intent browser = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
        browser.addCategory(Intent.CATEGORY_BROWSABLE);
        try {
            startActivity(browser);
        } catch (android.content.ActivityNotFoundException e) {
            status.setText("No browser is installed. Install Chrome and try again.");
        }
    }

    @Override protected void onDestroy() {
        if (bound) unbindService(connection);
        super.onDestroy();
    }
}
