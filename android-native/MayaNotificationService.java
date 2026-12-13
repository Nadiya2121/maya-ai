package com.maya.ai.assistant;

import android.app.Notification;
import android.os.Bundle;
import android.service.notification.NotificationListenerService;
import android.service.notification.StatusBarNotification;

import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.LinkedList;
import java.util.List;
import java.util.Locale;

public class MayaNotificationService extends NotificationListenerService {

    public static class NotifItem {
        public final String app;
        public final String title;
        public final String text;
        public final String time;

        public NotifItem(String app, String title, String text, String time) {
            this.app = app;
            this.title = title;
            this.text = text;
            this.time = time;
        }
    }

    private static final LinkedList<NotifItem> RECENT_NOTIFS = new LinkedList<>();
    private static final int MAX_ITEMS = 15;

    @Override
    public void onNotificationPosted(StatusBarNotification sbn) {
        if (sbn == null || sbn.isOngoing()) return;

        String pkg = sbn.getPackageName();
        String appLabel = mapPackageToLabel(pkg);
        if (appLabel == null) return;

        Notification notif = sbn.getNotification();
        if (notif == null || notif.extras == null) return;

        Bundle extras = notif.extras;
        CharSequence titleCs = extras.getCharSequence(Notification.EXTRA_TITLE);
        CharSequence textCs = extras.getCharSequence(Notification.EXTRA_TEXT);

        String title = titleCs != null ? titleCs.toString().trim() : "";
        String text = textCs != null ? textCs.toString().trim() : "";

        if (title.isEmpty() || text.isEmpty()) return;
        if (text.toLowerCase().contains("checking for new messages")) return;

        String timeStr = new SimpleDateFormat("hh:mm a", Locale.getDefault())
            .format(new Date(sbn.getPostTime()));

        synchronized (RECENT_NOTIFS) {
            if (!RECENT_NOTIFS.isEmpty()) {
                NotifItem first = RECENT_NOTIFS.getFirst();
                if (first.app.equals(appLabel)
                    && first.title.equals(title)
                    && first.text.equals(text)) {
                    return;
                }
            }
            RECENT_NOTIFS.addFirst(new NotifItem(appLabel, title, text, timeStr));
            while (RECENT_NOTIFS.size() > MAX_ITEMS) {
                RECENT_NOTIFS.removeLast();
            }
        }
    }

    public static List<NotifItem> getRecentNotifications() {
        synchronized (RECENT_NOTIFS) {
            return new ArrayList<>(RECENT_NOTIFS);
        }
    }

    private String mapPackageToLabel(String pkg) {
        if ("com.whatsapp".equals(pkg) || "com.whatsapp.w4b".equals(pkg)) return "WhatsApp";
        if ("com.facebook.orca".equals(pkg)) return "Messenger";
        if ("org.telegram.messenger".equals(pkg)) return "Telegram";
        if ("com.google.android.apps.messaging".equals(pkg)
            || "com.android.mms".equals(pkg)) return "SMS";
        if ("com.google.android.gm".equals(pkg)) return "Gmail";
        return null;
    }
}
