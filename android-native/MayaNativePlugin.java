package com.maya.ai.assistant;

import android.Manifest;
import android.content.ContentResolver;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.provider.ContactsContract;
import android.provider.MediaStore;
import android.provider.Settings;

import androidx.core.content.ContextCompat;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.Map;

@CapacitorPlugin(
    name = "MayaNative",
    permissions = {
        @Permission(alias = "contacts", strings = { Manifest.permission.READ_CONTACTS }),
        @Permission(alias = "call", strings = { Manifest.permission.CALL_PHONE })
    }
)
public class MayaNativePlugin extends Plugin {

    private static final Map<String, String> ALLOWED_PACKAGES = new HashMap<>();

    static {
        ALLOWED_PACKAGES.put("whatsapp", "com.whatsapp");
        ALLOWED_PACKAGES.put("youtube", "com.google.android.youtube");
        ALLOWED_PACKAGES.put("instagram", "com.instagram.android");
        ALLOWED_PACKAGES.put("facebook", "com.facebook.katana");
        ALLOWED_PACKAGES.put("maps", "com.google.android.apps.maps");
        ALLOWED_PACKAGES.put("chrome", "com.android.chrome");
        ALLOWED_PACKAGES.put("spotify", "com.spotify.music");
        ALLOWED_PACKAGES.put("telegram", "org.telegram.messenger");
    }

    @PluginMethod
    public void openWhatsApp(PluginCall call) {
        if (launchPackage("com.whatsapp") || launchPackage("com.whatsapp.w4b")) {
            JSObject ret = new JSObject();
            ret.put("success", true);
            ret.put("action", "openWhatsApp");
            ret.put("message", "WhatsApp opened on your phone.");
            call.resolve(ret);
            return;
        }
        JSObject ret = new JSObject();
        ret.put("success", false);
        ret.put("action", "openWhatsApp");
        ret.put("error", "WhatsApp is not installed on this device.");
        call.resolve(ret);
    }

    @PluginMethod
    public void openApp(PluginCall call) {
        String rawName = call.getString("appName", "");
        String appName = rawName != null ? rawName.trim().toLowerCase() : "";

        if ("camera".equals(appName)) {
            try {
                Intent camIntent = new Intent(MediaStore.INTENT_ACTION_STILL_IMAGE_CAMERA);
                camIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(camIntent);
                resolveSuccess(call, "openApp", "Camera opened.");
            } catch (Exception e) {
                resolveError(call, "openApp", "Unable to open camera: " + e.getMessage());
            }
            return;
        }

        if ("settings".equals(appName)) {
            try {
                Intent setIntent = new Intent(Settings.ACTION_SETTINGS);
                setIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(setIntent);
                resolveSuccess(call, "openApp", "Settings opened.");
            } catch (Exception e) {
                resolveError(call, "openApp", "Unable to open settings: " + e.getMessage());
            }
            return;
        }

        String pkg = ALLOWED_PACKAGES.get(appName);
        if (pkg == null) {
            resolveError(call, "openApp", "App '" + rawName + "' is not in the allowed list.");
            return;
        }

        if (launchPackage(pkg)) {
            resolveSuccess(call, "openApp", appName + " opened.");
        } else {
            resolveError(call, "openApp", appName + " is not installed on this phone.");
        }
    }

    @PluginMethod
    public void openUrl(PluginCall call) {
        String url = call.getString("url", "");
        if (url == null || (!url.startsWith("https://") && !url.startsWith("http://"))) {
            resolveError(call, "openUrl", "Only valid http/https URLs are allowed.");
            return;
        }
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            resolveSuccess(call, "openUrl", "Opened " + url);
        } catch (Exception e) {
            resolveError(call, "openUrl", "Failed to open URL: " + e.getMessage());
        }
    }

    @PluginMethod
    public void makeCall(PluginCall call) {
        String number = call.getString("phoneNumber", "");
        String cleaned = number != null ? number.replaceAll("[^\\d+]", "") : "";
        if (cleaned.length() < 3 || cleaned.length() > 16) {
            resolveError(call, "makeCall", "Invalid phone number.");
            return;
        }
        startPhoneIntent(call, "makeCall", cleaned, cleaned);
    }

    @PluginMethod
    public void callContact(PluginCall call) {
        String contactName = call.getString("contactName", "");
        if (contactName == null || contactName.trim().isEmpty()) {
            resolveError(call, "callContact", "Contact name cannot be empty.");
            return;
        }

        if (getPermissionState("contacts") != PermissionState.GRANTED) {
            requestPermissionForAlias("contacts", call, "contactsPermsCallback");
            return;
        }
        performContactSearchAndCall(call);
    }

    @PermissionCallback
    private void contactsPermsCallback(PluginCall call) {
        if (getPermissionState("contacts") == PermissionState.GRANTED) {
            performContactSearchAndCall(call);
        } else {
            resolveError(call, "callContact", "Contacts permission was denied.");
        }
    }

    private void performContactSearchAndCall(PluginCall call) {
        String queryName = call.getString("contactName", "").trim();
        ContentResolver cr = getContext().getContentResolver();

        Map<String, String> matches = new LinkedHashMap<>();
        Cursor cursor = null;
        try {
            String selection = ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME + " LIKE ?";
            String[] selectionArgs = new String[]{ "%" + queryName + "%" };
            cursor = cr.query(
                ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
                new String[]{
                    ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME,
                    ContactsContract.CommonDataKinds.Phone.NUMBER
                },
                selection,
                selectionArgs,
                ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME + " ASC"
            );

            if (cursor != null) {
                int nameIdx = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME);
                int numIdx = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.NUMBER);
                while (cursor.moveToNext() && matches.size() < 5) {
                    String name = cursor.getString(nameIdx);
                    String num = cursor.getString(numIdx);
                    if (name != null && num != null && !matches.containsKey(name)) {
                        matches.put(name, num.replaceAll("[^\\d+]", ""));
                    }
                }
            }
        } catch (Exception e) {
            resolveError(call, "callContact", "Failed reading contacts: " + e.getMessage());
            return;
        } finally {
            if (cursor != null) cursor.close();
        }

        if (matches.isEmpty()) {
            resolveError(call, "callContact", "No contact found matching '" + queryName + "'.");
            return;
        }

        if (matches.size() == 1) {
            Map.Entry<String, String> entry = matches.entrySet().iterator().next();
            startPhoneIntent(call, "callContact", entry.getValue(), entry.getKey());
            return;
        }

        // একাধিক কন্টাক্ট পাওয়া গেলে অনুমান না করে Gemini-কে লিস্ট পাঠানো
        JSArray arr = new JSArray();
        for (Map.Entry<String, String> entry : matches.entrySet()) {
            JSObject c = new JSObject();
            c.put("name", entry.getKey());
            c.put("phone", entry.getValue());
            arr.put(c);
        }

        JSObject ret = new JSObject();
        ret.put("success", false);
        ret.put("action", "callContact");
        ret.put("error", "Multiple matching contacts found. Ask the user which one to call.");
        ret.put("contacts", arr);
        call.resolve(ret);
    }

    private void startPhoneIntent(PluginCall call, String action, String number, String label) {
        try {
            boolean hasCallPerm = ContextCompat.checkSelfPermission(
                getContext(),
                Manifest.permission.CALL_PHONE
            ) == PackageManager.PERMISSION_GRANTED;

            Intent intent = new Intent(hasCallPerm ? Intent.ACTION_CALL : Intent.ACTION_DIAL);
            intent.setData(Uri.parse("tel:" + number));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);

            resolveSuccess(
                call,
                action,
                (hasCallPerm ? "Calling " : "Opened dialer for ") + label
            );
        } catch (Exception e) {
            resolveError(call, action, "Could not start call: " + e.getMessage());
        }
    }

    private boolean launchPackage(String packageName) {
        try {
            PackageManager pm = getContext().getPackageManager();
            Intent launchIntent = pm.getLaunchIntentForPackage(packageName);
            if (launchIntent != null) {
                launchIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(launchIntent);
                return true;
            }
        } catch (Exception ignored) {
        }
        return false;
    }

    private void resolveSuccess(PluginCall call, String action, String message) {
        JSObject ret = new JSObject();
        ret.put("success", true);
        ret.put("action", action);
        ret.put("message", message);
        call.resolve(ret);
    }

    private void resolveError(PluginCall call, String action, String error) {
        JSObject ret = new JSObject();
        ret.put("success", false);
        ret.put("action", action);
        ret.put("error", error);
        call.resolve(ret);
    }
}
