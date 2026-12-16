package com.maya.ai.assistant;

import android.app.Activity;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.PixelFormat;
import android.hardware.display.DisplayManager;
import android.hardware.display.VirtualDisplay;
import android.media.Image;
import android.media.ImageReader;
import android.media.projection.MediaProjection;
import android.media.projection.MediaProjectionManager;
import android.os.Build;
import android.os.Handler;
import android.os.HandlerThread;
import android.os.IBinder;
import android.os.Looper;
import android.util.Base64;
import android.util.DisplayMetrics;

import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;

public class MayaScreenService extends Service {

    public interface FrameCallback {
        void onFrame(String base64Jpeg);
        void onStopped();
    }

    private static final String CHANNEL_ID = "maya_screen_channel";
    private static FrameCallback frameCallback;

    private MediaProjection mediaProjection;
    private VirtualDisplay virtualDisplay;
    private ImageReader imageReader;
    private HandlerThread workerThread;
    private Handler workerHandler;
    private long lastSentMs = 0L;

    public static void setFrameCallback(FrameCallback cb) {
        frameCallback = cb;
    }

    @Override
    public void onCreate() {
        super.onCreate();
        workerThread = new HandlerThread("MayaScreenWorker");
        workerThread.start();
        workerHandler = new Handler(workerThread.getLooper());
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        startForegroundNotification();

        if (intent == null) {
            stopSelf();
            return START_NOT_STICKY;
        }

        int resultCode = intent.getIntExtra("resultCode", Activity.RESULT_CANCELED);
        Intent data;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            data = intent.getParcelableExtra("data", Intent.class);
        } else {
            @SuppressWarnings("deprecation")
            Intent legacy = intent.getParcelableExtra("data");
            data = legacy;
        }

        if (resultCode != Activity.RESULT_OK || data == null) {
            stopSelf();
            return START_NOT_STICKY;
        }

        MediaProjectionManager mpm = (MediaProjectionManager) getSystemService(Context.MEDIA_PROJECTION_SERVICE);
        if (mpm == null) {
            stopSelf();
            return START_NOT_STICKY;
        }

        cleanupProjection();
        mediaProjection = mpm.getMediaProjection(resultCode, data);
        if (mediaProjection == null) {
            stopSelf();
            return START_NOT_STICKY;
        }

        mediaProjection.registerCallback(new MediaProjection.Callback() {
            @Override
            public void onStop() {
                if (frameCallback != null) {
                    frameCallback.onStopped();
                }
                stopSelf();
            }
        }, new Handler(Looper.getMainLooper()));

        DisplayMetrics metrics = getResources().getDisplayMetrics();
        int srcW = Math.max(360, metrics.widthPixels);
        int srcH = Math.max(640, metrics.heightPixels);
        float scale = Math.min(1.0f, 720.0f / Math.max(srcW, srcH));
        final int capW = Math.max(320, Math.round(srcW * scale));
        final int capH = Math.max(320, Math.round(srcH * scale));

        imageReader = ImageReader.newInstance(capW, capH, PixelFormat.RGBA_8888, 2);
        imageReader.setOnImageAvailableListener(reader -> {
            Image image = null;
            try {
                image = reader.acquireLatestImage();
                if (image == null) return;

                long now = System.currentTimeMillis();
                if (now - lastSentMs < 1900) {
                    return;
                }
                lastSentMs = now;

                Image.Plane[] planes = image.getPlanes();
                if (planes.length == 0) return;

                ByteBuffer buffer = planes[0].getBuffer();
                int pixelStride = planes[0].getPixelStride();
                int rowStride = planes[0].getRowStride();
                int rowPadding = rowStride - pixelStride * capW;

                Bitmap fullBmp = Bitmap.createBitmap(
                    capW + Math.max(0, rowPadding / pixelStride),
                    capH,
                    Bitmap.Config.ARGB_8888
                );
                fullBmp.copyPixelsFromBuffer(buffer);

                Bitmap cropped = Bitmap.createBitmap(fullBmp, 0, 0, capW, capH);
                if (fullBmp != cropped) {
                    fullBmp.recycle();
                }

                ByteArrayOutputStream baos = new ByteArrayOutputStream();
                cropped.compress(Bitmap.CompressFormat.JPEG, 65, baos);
                cropped.recycle();

                String base64Jpeg = Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP);
                if (frameCallback != null) {
                    frameCallback.onFrame(base64Jpeg);
                }
            } catch (Exception ignored) {
            } finally {
                if (image != null) {
                    image.close();
                }
            }
        }, workerHandler);

        virtualDisplay = mediaProjection.createVirtualDisplay(
            "MayaScreenCapture",
            capW,
            capH,
            metrics.densityDpi,
            DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR,
            imageReader.getSurface(),
            null,
            workerHandler
        );

        return START_NOT_STICKY;
    }

    private void startForegroundNotification() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel ch = new NotificationChannel(
                CHANNEL_ID,
                "Maya Screen Scan",
                NotificationManager.IMPORTANCE_LOW
            );
            NotificationManager nm = getSystemService(NotificationManager.class);
            if (nm != null) nm.createNotificationChannel(ch);
        }

        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent pi = PendingIntent.getActivity(
            this,
            1,
            openIntent,
            PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT
        );

        Notification.Builder builder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            ? new Notification.Builder(this, CHANNEL_ID)
            : new Notification.Builder(this);

        Notification notif = builder
            .setContentTitle("MAYA স্ক্রিন স্ক্যান চালু")
            .setContentText("মায়া আপনার স্ক্রিন দেখে সাহায্য করতে প্রস্তুত")
            .setSmallIcon(android.R.drawable.ic_menu_view)
            .setContentIntent(pi)
            .setOngoing(true)
            .build();

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(102, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION);
        } else {
            startForeground(102, notif);
        }
    }

    private void cleanupProjection() {
        if (virtualDisplay != null) {
            try { virtualDisplay.release(); } catch (Exception ignored) {}
            virtualDisplay = null;
        }
        if (imageReader != null) {
            try { imageReader.close(); } catch (Exception ignored) {}
            imageReader = null;
        }
        if (mediaProjection != null) {
            try { mediaProjection.stop(); } catch (Exception ignored) {}
            mediaProjection = null;
        }
    }

    @Override
    public void onDestroy() {
        super.onDestroy();
        cleanupProjection();
        if (workerThread != null) {
            workerThread.quitSafely();
            workerThread = null;
        }
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
