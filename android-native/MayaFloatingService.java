package com.maya.ai.assistant;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.view.WindowManager;
import android.widget.LinearLayout;
import android.widget.TextView;

import androidx.core.content.ContextCompat;

public class MayaFloatingService extends Service {

    public interface HudActionListener {
        void onHudAction(String action);
    }

    private static final String CHANNEL_ID = "maya_floating_channel";
    private static HudActionListener actionListener;
    private static MayaFloatingService instance;

    private WindowManager windowManager;
    private LinearLayout floatingRoot;
    private TextView statusLabel;
    private TextView muteBtn;
    private final Handler mainHandler = new Handler(Looper.getMainLooper());

    public static void setActionListener(HudActionListener listener) {
        actionListener = listener;
    }

    public static void updateHudStatus(String status, boolean muted) {
        if (instance == null) return;
        instance.mainHandler.post(() -> {
            if (instance == null) return;
            if (instance.statusLabel != null) {
                instance.statusLabel.setText(status);
                int color = "SPEAKING".equals(status)
                    ? Color.parseColor("#00F0FF")
                    : "MUTED".equals(status)
                    ? Color.parseColor("#FBBF24")
                    : Color.parseColor("#34D399");
                instance.statusLabel.setTextColor(color);
            }
            if (instance.muteBtn != null) {
                instance.muteBtn.setText(muted ? "UNMUTE" : "MUTE");
            }
        });
    }

    @Override
    public void onCreate() {
        super.onCreate();
        instance = this;
        startForegroundNotification();
        createFloatingHud();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        startForegroundNotification();
        return START_STICKY;
    }

    private void startForegroundNotification() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel ch = new NotificationChannel(
                CHANNEL_ID,
                "Maya HUD Assistant",
                NotificationManager.IMPORTANCE_LOW
            );
            NotificationManager nm = getSystemService(NotificationManager.class);
            if (nm != null) nm.createNotificationChannel(ch);
        }

        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent pi = PendingIntent.getActivity(
            this,
            0,
            openIntent,
            PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT
        );

        Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            ? new Notification.Builder(this, CHANNEL_ID)
            : new Notification.Builder(this);

        Notification notif = builder
            .setContentTitle("MAYA HUD সক্রিয়")
            .setContentText("যেকোনো অ্যাপের ওপর থেকেই মায়ার সাথে কথা বলুন")
            .setSmallIcon(android.R.drawable.ic_btn_speak_now)
            .setContentIntent(pi)
            .setOngoing(true)
            .build();

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            int fgsType = ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE;
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO)
                == PackageManager.PERMISSION_GRANTED) {
                fgsType |= ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE;
            }
            startForeground(101, notif, fgsType);
        } else {
            startForeground(101, notif);
        }
    }

    private void createFloatingHud() {
        windowManager = (WindowManager) getSystemService(WINDOW_SERVICE);
        float d = getResources().getDisplayMetrics().density;
        int dp8 = Math.round(8 * d);
        int dp6 = Math.round(6 * d);
        int dp4 = Math.round(4 * d);

        floatingRoot = new LinearLayout(this);
        floatingRoot.setOrientation(LinearLayout.VERTICAL);
        floatingRoot.setGravity(Gravity.CENTER_HORIZONTAL);
        floatingRoot.setPadding(dp8, dp6, dp8, dp8);

        GradientDrawable cardBg = new GradientDrawable();
        cardBg.setCornerRadius(14 * d);
        cardBg.setColor(Color.parseColor("#EB041016"));
        cardBg.setStroke(Math.round(1.5f * d), Color.parseColor("#10B981"));
        floatingRoot.setBackground(cardBg);
        floatingRoot.setElevation(18f);

        // হেডার
        TextView title = new TextView(this);
        title.setText("• MAYA HUD");
        title.setTextSize(9.5f);
        title.setTypeface(Typeface.MONOSPACE, Typeface.BOLD);
        title.setTextColor(Color.parseColor("#6EE7B7"));
        title.setGravity(Gravity.START);
        floatingRoot.addView(title);

        // মাঝখানের গ্লোয়িং কোর
        TextView core = new TextView(this);
        core.setText("M");
        core.setTextSize(17);
        core.setTypeface(Typeface.DEFAULT_BOLD);
        core.setTextColor(Color.parseColor("#00F0FF"));
        core.setGravity(Gravity.CENTER);

        GradientDrawable coreBg = new GradientDrawable();
        coreBg.setShape(GradientDrawable.OVAL);
        coreBg.setColor(Color.parseColor("#142838"));
        coreBg.setStroke(Math.round(2 * d), Color.parseColor("#00F0FF"));
        core.setBackground(coreBg);

        int coreSize = Math.round(44 * d);
        LinearLayout.LayoutParams coreLp = new LinearLayout.LayoutParams(coreSize, coreSize);
        coreLp.topMargin = dp6;
        coreLp.bottomMargin = dp4;
        floatingRoot.addView(core, coreLp);

        core.setOnClickListener(v -> openMainApp());

        // স্ট্যাটাস টেক্সট
        statusLabel = new TextView(this);
        statusLabel.setText("READY");
        statusLabel.setTextSize(9);
        statusLabel.setTypeface(Typeface.MONOSPACE, Typeface.BOLD);
        statusLabel.setTextColor(Color.parseColor("#34D399"));
        statusLabel.setGravity(Gravity.CENTER);
        floatingRoot.addView(statusLabel);

        // নিচের STOP | MUTE বাটন সারি
        LinearLayout btnRow = new LinearLayout(this);
        btnRow.setOrientation(LinearLayout.HORIZONTAL);
        btnRow.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams rowLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        rowLp.topMargin = dp6;

        TextView stopBtn = createMiniButton("STOP", "#F43F5E", "#380D18", d);
        stopBtn.setOnClickListener(v -> {
            if (actionListener != null) {
                actionListener.onHudAction("terminate");
            }
        });

        muteBtn = createMiniButton("MUTE", "#00F0FF", "#08222B", d);
        LinearLayout.LayoutParams muteLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        muteLp.leftMargin = dp6;
        muteBtn.setOnClickListener(v -> {
            if (actionListener != null) {
                actionListener.onHudAction("mute_toggle");
            }
        });

        btnRow.addView(stopBtn);
        btnRow.addView(muteBtn, muteLp);
        floatingRoot.addView(btnRow, rowLp);

        int layoutType = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
            : WindowManager.LayoutParams.TYPE_PHONE;

        final WindowManager.LayoutParams params = new WindowManager.LayoutParams(
            Math.round(138 * d),
            WindowManager.LayoutParams.WRAP_CONTENT,
            layoutType,
            WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE,
            PixelFormat.TRANSLUCENT
        );
        params.gravity = Gravity.TOP | Gravity.START;
        params.x = Math.round(16 * d);
        params.y = Math.round(180 * d);

        floatingRoot.setOnTouchListener(new View.OnTouchListener() {
            private int initialX, initialY;
            private float initialTouchX, initialTouchY;
            private boolean moved;

            @Override
            public boolean onTouch(View v, MotionEvent event) {
                switch (event.getAction()) {
                    case MotionEvent.ACTION_DOWN:
                        initialX = params.x;
                        initialY = params.y;
                        initialTouchX = event.getRawX();
                        initialTouchY = event.getRawY();
                        moved = false;
                        return true;

                    case MotionEvent.ACTION_MOVE:
                        int dx = Math.round(event.getRawX() - initialTouchX);
                        int dy = Math.round(event.getRawY() - initialTouchY);
                        if (Math.abs(dx) > 8 || Math.abs(dy) > 8) {
                            moved = true;
                            params.x = initialX + dx;
                            params.y = initialY + dy;
                            if (windowManager != null) {
                                windowManager.updateViewLayout(floatingRoot, params);
                            }
                        }
                        return true;

                    case MotionEvent.ACTION_UP:
                        if (!moved) {
                            openMainApp();
                        }
                        return true;
                }
                return false;
            }
        });

        if (windowManager != null) {
            windowManager.addView(floatingRoot, params);
        }
    }

    private TextView createMiniButton(String label, String textColor, String bgColor, float d) {
        TextView btn = new TextView(this);
        btn.setText(label);
        btn.setTextSize(9);
        btn.setTypeface(Typeface.MONOSPACE, Typeface.BOLD);
        btn.setTextColor(Color.parseColor(textColor));
        btn.setPadding(Math.round(8 * d), Math.round(4 * d), Math.round(8 * d), Math.round(4 * d));
        GradientDrawable bg = new GradientDrawable();
        bg.setCornerRadius(6 * d);
        bg.setColor(Color.parseColor(bgColor));
        bg.setStroke(Math.round(1 * d), Color.parseColor(textColor));
        btn.setBackground(bg);
        return btn;
    }

    private void openMainApp() {
        Intent launch = new Intent(MayaFloatingService.this, MainActivity.class);
        launch.addFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK
            | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT
            | Intent.FLAG_ACTIVITY_SINGLE_TOP
        );
        startActivity(launch);
    }

    @Override
    public void onDestroy() {
        super.onDestroy();
        instance = null;
        if (windowManager != null && floatingRoot != null) {
            try {
                windowManager.removeView(floatingRoot);
            } catch (Exception ignored) {}
        }
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
