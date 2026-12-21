package com.maya.ai.assistant;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.UriPermission;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.hardware.camera2.CameraCharacteristics;
import android.hardware.camera2.CameraManager;
import android.media.MediaRecorder;
import android.media.projection.MediaProjectionManager;
import android.net.Uri;
import android.os.Build;
import android.os.ParcelFileDescriptor;
import android.provider.AlarmClock;
import android.provider.ContactsContract;
import android.provider.DocumentsContract;
import android.provider.MediaStore;
import android.provider.OpenableColumns;
import android.provider.Settings;

import androidx.activity.result.ActivityResult;
import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

@CapacitorPlugin(
    name = "MayaNative",
    permissions = {
        @Permission(alias = "contacts", strings = { Manifest.permission.READ_CONTACTS }),
        @Permission(alias = "call", strings = { Manifest.permission.CALL_PHONE }),
        @Permission(alias = "audio", strings = { Manifest.permission.RECORD_AUDIO })
    }
)
public class MayaNativePlugin extends Plugin {

    private static final String PREFS_NAME = "maya_dev_prefs";
    private static final String KEY_FOLDER_URI = "project_folder_uri";
    private static final String KEY_FOLDER_NAME = "project_folder_name";
    private static final Set<String> IGNORED_DIRS = new HashSet<>(Arrays.asList(
        "node_modules", ".git", "dist", "build", ".gradle", ".idea", "__pycache__"
    ));

    private static final Map<String, String> ALLOWED_PACKAGES = new HashMap<>();

    static {
        ALLOWED_PACKAGES.put("whatsapp", "com.whatsapp");
        ALLOWED_PACKAGES.put("youtube", "com.google.android.youtube");
        ALLOWED_PACKAGES.put("instagram", "com.instagram.android");
        ALLOWED_PACKAGES.put("facebook", "com.facebook.katana");
        ALLOWED_PACKAGES.put("playstore", "com.android.vending");
        ALLOWED_PACKAGES.put("maps", "com.google.android.apps.maps");
        ALLOWED_PACKAGES.put("chrome", "com.android.chrome");
        ALLOWED_PACKAGES.put("spotify", "com.spotify.music");
        ALLOWED_PACKAGES.put("telegram", "org.telegram.messenger");
        ALLOWED_PACKAGES.put("gmail", "com.google.android.gm");
    }

    @Override
    public void load() {
        super.load();
        registerHudListener();
    }

    private void registerHudListener() {
        MayaFloatingService.setActionListener(action -> {
            JSObject payload = new JSObject();
            payload.put("action", action);
            notifyListeners("hudAction", payload);
        });
    }

    // =========================================================================
    // 🎬 বড় ভিডিও (২GB পর্যন্ত) স্ট্রিমিং আপলোড + লাইভ % প্রগ্রেস
    // =========================================================================
    @PluginMethod
    public void pickAndUploadLargeVideo(PluginCall call) {
        String videoRepo = call.getString("videoRepo", "").trim();
        String token = call.getString("githubToken", "").trim();
        if (videoRepo.isEmpty() || token.isEmpty()) {
            resolveError(call, "pickAndUploadLargeVideo", "GitHub Token ও Video Studio Repo আগে সেট করুন।");
            return;
        }

        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("video/*");
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        startActivityForResult(call, intent, "handleLargeVideoPickResult");
    }

    @ActivityCallback
    private void handleLargeVideoPickResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null || result.getData().getData() == null) {
            resolveError(call, "pickAndUploadLargeVideo", "ভিডিও বাছাই বাতিল হয়েছে।");
            return;
        }

        Uri videoUri = result.getData().getData();
        String videoRepo = call.getString("videoRepo", "").trim();
        String token = call.getString("githubToken", "").trim();

        new Thread(() -> streamVideoToGithubRelease(call, videoUri, videoRepo, token)).start();
    }

    private void streamVideoToGithubRelease(PluginCall call, Uri videoUri, String videoRepo, String token) {
        try {
            ContentResolver cr = getContext().getContentResolver();
            String rawName = "video.mp4";
            long fileSize = -1;

            try (Cursor c = cr.query(videoUri, new String[]{ OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE }, null, null, null)) {
                if (c != null && c.moveToFirst()) {
                    String n = c.getString(0);
                    if (n != null && !n.trim().isEmpty()) rawName = n.trim();
                    if (!c.isNull(1)) fileSize = c.getLong(1);
                }
            }

            if (fileSize <= 0) {
                try (ParcelFileDescriptor pfd = cr.openFileDescriptor(videoUri, "r")) {
                    if (pfd != null) fileSize = pfd.getStatSize();
                } catch (Exception ignored) {}
            }

            String safeName = System.currentTimeMillis() + "_" + rawName.replaceAll("[^a-zA-Z0-9._-]", "_");
            emitUploadProgress(0, 0, fileSize, rawName);

            long releaseId = ensureDubInboxRelease(videoRepo, token);
            String uploadUrl = "https://uploads.github.com/repos/" + videoRepo + "/releases/"
                + releaseId + "/assets?name=" + URLEncoder.encode(safeName, "UTF-8");

            HttpURLConnection conn = (HttpURLConnection) new URL(uploadUrl).openConnection();
            conn.setDoOutput(true);
            conn.setRequestMethod("POST");
            conn.setConnectTimeout(20000);
            conn.setReadTimeout(120000);
            conn.setRequestProperty("Authorization", "Bearer " + token);
            conn.setRequestProperty("Accept", "application/vnd.github+json");
            conn.setRequestProperty("Content-Type", "application/octet-stream");

            if (fileSize > 0) {
                conn.setFixedLengthStreamingMode(fileSize);
            } else {
                conn.setChunkedStreamingMode(65536);
            }

            long loaded = 0;
            int lastPercent = -1;
            long lastEmitMs = 0;

            try (InputStream is = cr.openInputStream(videoUri);
                 OutputStream os = conn.getOutputStream()) {
                if (is == null) {
                    resolveError(call, "pickAndUploadLargeVideo", "ভিডিও ফাইল পড়া যায়নি।");
                    return;
                }
                byte[] buf = new byte[65536];
                int read;
                while ((read = is.read(buf)) != -1) {
                    os.write(buf, 0, read);
                    loaded += read;
                    long now = System.currentTimeMillis();
                    int pct = (fileSize > 0) ? (int) Math.min(99, (loaded * 100L) / fileSize) : 0;
                    if (pct != lastPercent && (now - lastEmitMs > 250 || pct == 99)) {
                        lastPercent = pct;
                        lastEmitMs = now;
                        emitUploadProgress(pct, loaded, fileSize, rawName);
                    }
                }
                os.flush();
            }

            int code = conn.getResponseCode();
            InputStream respStream = (code >= 200 && code < 300) ? conn.getInputStream() : conn.getErrorStream();
            String respBody = readAllText(respStream);

            if (code < 200 || code >= 300) {
                resolveError(call, "pickAndUploadLargeVideo", "আপলোড ব্যর্থ (" + code + "): " + respBody);
                return;
            }

            JSONObject json = new JSONObject(respBody);
            long assetId = json.getLong("id");
            emitUploadProgress(100, loaded, fileSize, rawName);

            JSObject ret = new JSObject();
            ret.put("success", true);
            ret.put("action", "pickAndUploadLargeVideo");
            ret.put("assetId", String.valueOf(assetId));
            ret.put("fileName", rawName);
            ret.put("message", "✅ ভিডিও আপলোড সম্পন্ন হয়েছে: " + rawName);
            call.resolve(ret);
        } catch (Exception e) {
            resolveError(call, "pickAndUploadLargeVideo", "আপলোড এরর: " + e.getMessage());
        }
    }

    private long ensureDubInboxRelease(String videoRepo, String token) throws Exception {
        String getUrl = "https://api.github.com/repos/" + videoRepo + "/releases/tags/dub-inbox";
        HttpURLConnection getConn = (HttpURLConnection) new URL(getUrl).openConnection();
        getConn.setRequestMethod("GET");
        getConn.setRequestProperty("Authorization", "Bearer " + token);
        getConn.setRequestProperty("Accept", "application/vnd.github+json");

        if (getConn.getResponseCode() == 200) {
            JSONObject obj = new JSONObject(readAllText(getConn.getInputStream()));
            return obj.getLong("id");
        }

        String createUrl = "https://api.github.com/repos/" + videoRepo + "/releases";
        HttpURLConnection postConn = (HttpURLConnection) new URL(createUrl).openConnection();
        postConn.setDoOutput(true);
        postConn.setRequestMethod("POST");
        postConn.setRequestProperty("Authorization", "Bearer " + token);
        postConn.setRequestProperty("Accept", "application/vnd.github+json");
        postConn.setRequestProperty("Content-Type", "application/json");

        JSONObject body = new JSONObject();
        body.put("tag_name", "dub-inbox");
        body.put("name", "Maya Dubbing Inbox");
        body.put("body", "Temporary storage for Maya AI video dubbing");
        body.put("prerelease", false);

        try (OutputStream os = postConn.getOutputStream()) {
            os.write(body.toString().getBytes(StandardCharsets.UTF_8));
        }

        int code = postConn.getResponseCode();
        InputStream rs = (code >= 200 && code < 300) ? postConn.getInputStream() : postConn.getErrorStream();
        String respText = readAllText(rs);
        if (code < 200 || code >= 300) {
            throw new RuntimeException("Could not create dub-inbox release (" + code + "): " + respText);
        }
        return new JSONObject(respText).getLong("id");
    }

    private void emitUploadProgress(int percent, long loadedBytes, long totalBytes, String fileName) {
        JSObject payload = new JSObject();
        payload.put("percent", percent);
        payload.put("loadedBytes", loadedBytes);
        payload.put("totalBytes", totalBytes);
        payload.put("fileName", fileName);
        notifyListeners("uploadProgress", payload);
    }

    private String readAllText(InputStream is) throws Exception {
        if (is == null) return "";
        try (BufferedReader br = new BufferedReader(new InputStreamReader(is, StandardCharsets.UTF_8))) {
            StringBuilder sb = new StringBuilder();
            String line;
            while ((line = br.readLine()) != null) sb.append(line);
            return sb.toString();
        }
    }

    // =========================================================================
    // 🏠 হোমস্ক্রিন ও ভাসমান HUD কন্ট্রোল
    // =========================================================================
    @PluginMethod
    public void goHome(PluginCall call) {
        try {
            Intent home = new Intent(Intent.ACTION_MAIN);
            home.addCategory(Intent.CATEGORY_HOME);
            home.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(home);
            resolveSuccess(call, "goHome", "Returned to Home Screen.");
        } catch (Exception e) {
            resolveError(call, "goHome", "Could not go home: " + e.getMessage());
        }
    }

    @PluginMethod
    public void updateFloatingHud(PluginCall call) {
        String status = call.getString("statusText", "READY");
        boolean muted = Boolean.TRUE.equals(call.getBoolean("muted", false));
        MayaFloatingService.updateHudStatus(status != null ? status : "READY", muted);
        resolveSuccess(call, "updateFloatingHud", "HUD updated.");
    }

    // =========================================================================
    // 📁 লোকাল প্রজেক্ট ফোল্ডার পারমিশন, পড়া, লেখা ও সেভ (Android SAF)
    // =========================================================================
    @PluginMethod
    public void pickProjectFolder(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
        intent.addFlags(
            Intent.FLAG_GRANT_READ_URI_PERMISSION
            | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
            | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION
            | Intent.FLAG_GRANT_PREFIX_URI_PERMISSION
        );
        startActivityForResult(call, intent, "handleFolderPickResult");
    }

    @ActivityCallback
    private void handleFolderPickResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null) {
            resolveError(call, "pickProjectFolder", "Folder selection was cancelled.");
            return;
        }
        Uri treeUri = result.getData().getData();
        if (treeUri == null) {
            resolveError(call, "pickProjectFolder", "No folder URI returned.");
            return;
        }

        try {
            int takeFlags = Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION;
            getContext().getContentResolver().takePersistableUriPermission(treeUri, takeFlags);

            String folderName = extractTreeFolderName(treeUri);
            SharedPreferences prefs = getContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            prefs.edit()
                .putString(KEY_FOLDER_URI, treeUri.toString())
                .putString(KEY_FOLDER_NAME, folderName)
                .apply();

            JSObject ret = new JSObject();
            ret.put("success", true);
            ret.put("action", "pickProjectFolder");
            ret.put("folderName", folderName);
            ret.put("message", "Project folder linked: " + folderName);
            call.resolve(ret);
        } catch (Exception e) {
            resolveError(call, "pickProjectFolder", "Failed to save folder permission: " + e.getMessage());
        }
    }

    @PluginMethod
    public void getSelectedFolderInfo(PluginCall call) {
        Uri treeUri = getPersistedFolderUri();
        SharedPreferences prefs = getContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String name = prefs.getString(KEY_FOLDER_NAME, "");

        JSObject ret = new JSObject();
        ret.put("success", true);
        ret.put("action", "getSelectedFolderInfo");
        ret.put("hasFolder", treeUri != null);
        ret.put("folderName", treeUri != null ? name : "");
        call.resolve(ret);
    }

    @PluginMethod
    public void listProjectFiles(PluginCall call) {
        Uri treeUri = getPersistedFolderUri();
        if (treeUri == null) {
            resolveError(call, "listProjectFiles", "No local project folder selected yet.");
            return;
        }

        try {
            List<String> filePaths = new ArrayList<>();
            String rootDocId = DocumentsContract.getTreeDocumentId(treeUri);
            traverseTree(getContext().getContentResolver(), treeUri, rootDocId, "", filePaths, 150);

            JSArray arr = new JSArray();
            for (String p : filePaths) {
                arr.put(p);
            }

            SharedPreferences prefs = getContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            String folderName = prefs.getString(KEY_FOLDER_NAME, "Project");

            JSObject ret = new JSObject();
            ret.put("success", true);
            ret.put("action", "listProjectFiles");
            ret.put("folderName", folderName);
            ret.put("files", arr);
            ret.put("message", "Found " + filePaths.size() + " files in " + folderName);
            call.resolve(ret);
        } catch (Exception e) {
            resolveError(call, "listProjectFiles", "Could not list project files: " + e.getMessage());
        }
    }

    @PluginMethod
    public void readProjectFile(PluginCall call) {
        Uri treeUri = getPersistedFolderUri();
        if (treeUri == null) {
            resolveError(call, "readProjectFile", "No local project folder selected yet.");
            return;
        }

        String relPath = normalizeRelPath(call.getString("filePath", ""));
        if (relPath == null) {
            resolveError(call, "readProjectFile", "Invalid file path.");
            return;
        }

        try {
            ContentResolver cr = getContext().getContentResolver();
            String docId = findDocumentIdByPath(cr, treeUri, relPath);
            if (docId == null) {
                resolveError(call, "readProjectFile", "File not found: " + relPath);
                return;
            }

            Uri fileUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, docId);
            try (InputStream is = cr.openInputStream(fileUri)) {
                if (is == null) {
                    resolveError(call, "readProjectFile", "Unable to open file stream.");
                    return;
                }
                ByteArrayOutputStream baos = new ByteArrayOutputStream();
                byte[] buf = new byte[4096];
                int read;
                int total = 0;
                while ((read = is.read(buf)) != -1) {
                    total += read;
                    if (total > 512 * 1024) {
                        resolveError(call, "readProjectFile", "File is larger than 512KB.");
                        return;
                    }
                    baos.write(buf, 0, read);
                }
                String content = new String(baos.toByteArray(), StandardCharsets.UTF_8);

                JSObject ret = new JSObject();
                ret.put("success", true);
                ret.put("action", "readProjectFile");
                ret.put("content", content);
                ret.put("message", "Read " + relPath);
                call.resolve(ret);
            }
        } catch (Exception e) {
            resolveError(call, "readProjectFile", "Failed reading file: " + e.getMessage());
        }
    }

    @PluginMethod
    public void writeProjectFile(PluginCall call) {
        Uri treeUri = getPersistedFolderUri();
        if (treeUri == null) {
            resolveError(call, "writeProjectFile", "No local project folder selected yet.");
            return;
        }

        String relPath = normalizeRelPath(call.getString("filePath", ""));
        String content = call.getString("content", "");
        if (relPath == null) {
            resolveError(call, "writeProjectFile", "Invalid file path.");
            return;
        }
        if (content == null) content = "";

        try {
            ContentResolver cr = getContext().getContentResolver();
            String[] parts = relPath.split("/");
            String currentDocId = DocumentsContract.getTreeDocumentId(treeUri);

            for (int i = 0; i < parts.length - 1; i++) {
                String dirName = parts[i];
                String childDirId = findDirectChildId(cr, treeUri, currentDocId, dirName, true);
                if (childDirId == null) {
                    Uri parentUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, currentDocId);
                    Uri createdDir = DocumentsContract.createDocument(
                        cr,
                        parentUri,
                        DocumentsContract.Document.MIME_TYPE_DIR,
                        dirName
                    );
                    if (createdDir == null) {
                        resolveError(call, "writeProjectFile", "Could not create folder: " + dirName);
                        return;
                    }
                    currentDocId = DocumentsContract.getDocumentId(createdDir);
                } else {
                    currentDocId = childDirId;
                }
            }

            String fileName = parts[parts.length - 1];
            String targetDocId = findDirectChildId(cr, treeUri, currentDocId, fileName, false);
            Uri targetFileUri;

            if (targetDocId != null) {
                targetFileUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, targetDocId);
            } else {
                Uri parentUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, currentDocId);
                targetFileUri = DocumentsContract.createDocument(
                    cr,
                    parentUri,
                    "application/octet-stream",
                    fileName
                );
                if (targetFileUri == null) {
                    resolveError(call, "writeProjectFile", "Could not create file: " + relPath);
                    return;
                }
            }

            byte[] bytes = content.getBytes(StandardCharsets.UTF_8);
            boolean written = false;

            try (ParcelFileDescriptor pfd = cr.openFileDescriptor(targetFileUri, "rw")) {
                if (pfd != null) {
                    try (FileOutputStream fos = new FileOutputStream(pfd.getFileDescriptor())) {
                        fos.getChannel().truncate(0);
                        fos.write(bytes);
                        fos.flush();
                        written = true;
                    }
                }
            } catch (Exception ignored) {}

            if (!written) {
                try (OutputStream os = cr.openOutputStream(targetFileUri, "wt")) {
                    if (os != null) {
                        os.write(bytes);
                        os.flush();
                        written = true;
                    }
                }
            }

            if (written) {
                resolveSuccess(call, "writeProjectFile", "Saved file successfully: " + relPath);
            } else {
                resolveError(call, "writeProjectFile", "Could not write to file: " + relPath);
            }
        } catch (Exception e) {
            resolveError(call, "writeProjectFile", "Failed saving file: " + e.getMessage());
        }
    }

    private Uri getPersistedFolderUri() {
        SharedPreferences prefs = getContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String saved = prefs.getString(KEY_FOLDER_URI, null);
        if (saved == null || saved.isEmpty()) return null;

        Uri uri = Uri.parse(saved);
        List<UriPermission> perms = getContext().getContentResolver().getPersistedUriPermissions();
        for (UriPermission p : perms) {
            if (p.getUri().equals(uri) && p.isReadPermission() && p.isWritePermission()) {
                return uri;
            }
        }
        return null;
    }

    private String extractTreeFolderName(Uri treeUri) {
        try {
            String rootId = DocumentsContract.getTreeDocumentId(treeUri);
            Uri rootUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, rootId);
            try (Cursor c = getContext().getContentResolver().query(
                rootUri,
                new String[]{ DocumentsContract.Document.COLUMN_DISPLAY_NAME },
                null, null, null
            )) {
                if (c != null && c.moveToFirst()) {
                    String name = c.getString(0);
                    if (name != null && !name.trim().isEmpty()) return name.trim();
                }
            }
        } catch (Exception ignored) {}
        String seg = treeUri.getLastPathSegment();
        if (seg != null && seg.contains(":")) {
            seg = seg.substring(seg.lastIndexOf(':') + 1);
        }
        return (seg != null && !seg.isEmpty()) ? seg : "ProjectFolder";
    }

    private String normalizeRelPath(String raw) {
        if (raw == null) return null;
        String clean = raw.replace("\\", "/").replaceAll("^/+|/+$", "").trim();
        if (clean.isEmpty()) return null;
        for (String seg : clean.split("/")) {
            if (seg.isEmpty() || ".".equals(seg) || "..".equals(seg)) {
                return null;
            }
        }
        return clean;
    }

    private void traverseTree(
        ContentResolver cr,
        Uri treeUri,
        String parentDocId,
        String prefix,
        List<String> out,
        int limit
    ) {
        if (out.size() >= limit) return;
        Uri childrenUri = DocumentsContract.buildChildDocumentsUriUsingTree(treeUri, parentDocId);
        try (Cursor c = cr.query(
            childrenUri,
            new String[]{
                DocumentsContract.Document.COLUMN_DOCUMENT_ID,
                DocumentsContract.Document.COLUMN_DISPLAY_NAME,
                DocumentsContract.Document.COLUMN_MIME_TYPE
            },
            null, null, null
        )) {
            if (c == null) return;
            while (c.moveToNext() && out.size() < limit) {
                String docId = c.getString(0);
                String name = c.getString(1);
                String mime = c.getString(2);
                if (name == null) continue;

                String rel = prefix.isEmpty() ? name : prefix + "/" + name;
                if (DocumentsContract.Document.MIME_TYPE_DIR.equals(mime)) {
                    if (!IGNORED_DIRS.contains(name)) {
                        traverseTree(cr, treeUri, docId, rel, out, limit);
                    }
                } else {
                    out.add(rel);
                }
            }
        } catch (Exception ignored) {}
    }

    private String findDocumentIdByPath(ContentResolver cr, Uri treeUri, String relPath) {
        String[] parts = relPath.split("/");
        String currentId = DocumentsContract.getTreeDocumentId(treeUri);
        for (int i = 0; i < parts.length; i++) {
            boolean wantDir = (i < parts.length - 1);
            currentId = findDirectChildId(cr, treeUri, currentId, parts[i], wantDir);
            if (currentId == null) return null;
        }
        return currentId;
    }

    private String findDirectChildId(
        ContentResolver cr,
        Uri treeUri,
        String parentDocId,
        String targetName,
        boolean expectDir
    ) {
        Uri childrenUri = DocumentsContract.buildChildDocumentsUriUsingTree(treeUri, parentDocId);
        try (Cursor c = cr.query(
            childrenUri,
            new String[]{
                DocumentsContract.Document.COLUMN_DOCUMENT_ID,
                DocumentsContract.Document.COLUMN_DISPLAY_NAME,
                DocumentsContract.Document.COLUMN_MIME_TYPE
            },
            null, null, null
        )) {
            if (c == null) return null;
            while (c.moveToNext()) {
                String docId = c.getString(0);
                String name = c.getString(1);
                String mime = c.getString(2);
                boolean isDir = DocumentsContract.Document.MIME_TYPE_DIR.equals(mime);
                if (targetName.equals(name) && isDir == expectDir) {
                    return docId;
                }
            }
        } catch (Exception ignored) {}
        return null;
    }

    // =========================================================================
    // 📱 অ্যাপ ওপেন, কল, মেসেজ, ভিশন ও সেটিংস টুলস
    // =========================================================================
    @PluginMethod
    public void openWhatsApp(PluginCall call) {
        if (launchPackage("com.whatsapp") || launchPackage("com.whatsapp.w4b")) {
            resolveSuccess(call, "openWhatsApp", "WhatsApp opened on your phone.");
        } else {
            resolveError(call, "openWhatsApp", "WhatsApp is not installed on this device.");
        }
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
            requestPermissionForAlias("contacts", call, "contactsCallCallback");
            return;
        }
        executeCallContact(call);
    }

    @PermissionCallback
    private void contactsCallCallback(PluginCall call) {
        if (getPermissionState("contacts") == PermissionState.GRANTED) {
            executeCallContact(call);
        } else {
            resolveError(call, "callContact", "Contacts permission was denied.");
        }
    }

    private void executeCallContact(PluginCall call) {
        String queryName = call.getString("contactName", "").trim();
        Map<String, String> matches = findMatchingContacts(queryName);
        if (matches == null) {
            resolveError(call, "callContact", "Failed reading contacts.");
            return;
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
        resolveMultipleContacts(call, "callContact", matches);
    }

    @PluginMethod
    public void sendWhatsAppMessage(PluginCall call) {
        String target = call.getString("contactOrPhone", "").trim();
        String message = call.getString("message", "").trim();
        if (message.isEmpty()) {
            resolveError(call, "sendWhatsAppMessage", "Message cannot be empty.");
            return;
        }

        if (target.matches("^[+\\d\\s-]{5,}$")) {
            openWhatsAppWithNumber(call, target.replaceAll("[^\\d+]", ""), message);
            return;
        }

        if (!target.isEmpty()) {
            if (getPermissionState("contacts") != PermissionState.GRANTED) {
                requestPermissionForAlias("contacts", call, "contactsWaMsgCallback");
                return;
            }
            executeWaMessageWithContact(call, target, message);
            return;
        }

        try {
            Intent intent = new Intent(Intent.ACTION_SEND);
            intent.setType("text/plain");
            intent.setPackage("com.whatsapp");
            intent.putExtra(Intent.EXTRA_TEXT, message);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            resolveSuccess(call, "sendWhatsAppMessage", "Opened WhatsApp to choose recipient and send.");
        } catch (Exception e) {
            resolveError(call, "sendWhatsAppMessage", "WhatsApp not available: " + e.getMessage());
        }
    }

    @PermissionCallback
    private void contactsWaMsgCallback(PluginCall call) {
        if (getPermissionState("contacts") == PermissionState.GRANTED) {
            executeWaMessageWithContact(
                call,
                call.getString("contactOrPhone", "").trim(),
                call.getString("message", "").trim()
            );
        } else {
            resolveError(call, "sendWhatsAppMessage", "Contacts permission denied.");
        }
    }

    private void executeWaMessageWithContact(PluginCall call, String name, String message) {
        Map<String, String> matches = findMatchingContacts(name);
        if (matches == null || matches.isEmpty()) {
            resolveError(call, "sendWhatsAppMessage", "Contact '" + name + "' not found.");
            return;
        }
        if (matches.size() > 1) {
            resolveMultipleContacts(call, "sendWhatsAppMessage", matches);
            return;
        }
        String phone = matches.values().iterator().next();
        openWhatsAppWithNumber(call, phone, message);
    }

    private void openWhatsAppWithNumber(PluginCall call, String phone, String message) {
        try {
            String digits = phone.replace("+", "");
            if (digits.startsWith("01") && digits.length() == 11) {
                digits = "88" + digits;
            }
            String url = "https://api.whatsapp.com/send?phone=" + digits
                + "&text=" + URLEncoder.encode(message, "UTF-8");
            Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            resolveSuccess(call, "sendWhatsAppMessage", "Opened WhatsApp chat with message ready.");
        } catch (Exception e) {
            resolveError(call, "sendWhatsAppMessage", "Could not open WhatsApp: " + e.getMessage());
        }
    }

    @PluginMethod
    public void sendSMS(PluginCall call) {
        String target = call.getString("contactOrPhone", "").trim();
        String message = call.getString("message", "").trim();

        if (target.matches("^[+\\d\\s-]{3,}$")) {
            openSmsComposer(call, target.replaceAll("[^\\d+]", ""), message);
            return;
        }
        if (!target.isEmpty()) {
            if (getPermissionState("contacts") != PermissionState.GRANTED) {
                requestPermissionForAlias("contacts", call, "contactsSmsCallback");
                return;
            }
            Map<String, String> matches = findMatchingContacts(target);
            if (matches == null || matches.isEmpty()) {
                resolveError(call, "sendSMS", "Contact '" + target + "' not found.");
                return;
            }
            if (matches.size() > 1) {
                resolveMultipleContacts(call, "sendSMS", matches);
                return;
            }
            openSmsComposer(call, matches.values().iterator().next(), message);
            return;
        }
        openSmsComposer(call, "", message);
    }

    @PermissionCallback
    private void contactsSmsCallback(PluginCall call) {
        if (getPermissionState("contacts") == PermissionState.GRANTED) {
            sendSMS(call);
        } else {
            resolveError(call, "sendSMS", "Contacts permission denied.");
        }
    }

    private void openSmsComposer(PluginCall call, String phone, String message) {
        try {
            Intent intent = new Intent(Intent.ACTION_SENDTO, Uri.parse("smsto:" + phone));
            intent.putExtra("sms_body", message);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            resolveSuccess(call, "sendSMS", "Opened SMS app with your message ready.");
        } catch (Exception e) {
            resolveError(call, "sendSMS", "Failed to open SMS app: " + e.getMessage());
        }
    }

    @PluginMethod
    public void sendEmail(PluginCall call) {
        String toEmail = call.getString("toEmail", "").trim();
        String subject = call.getString("subject", "");
        String body = call.getString("body", "");

        try {
            Intent intent = new Intent(Intent.ACTION_SENDTO, Uri.parse("mailto:" + Uri.encode(toEmail)));
            intent.putExtra(Intent.EXTRA_SUBJECT, subject);
            intent.putExtra(Intent.EXTRA_TEXT, body);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            resolveSuccess(call, "sendEmail", "Opened email app with subject and message ready.");
        } catch (Exception e) {
            resolveError(call, "sendEmail", "No email app found: " + e.getMessage());
        }
    }

    @PluginMethod
    public void sendVoiceMessage(PluginCall call) {
        if (getPermissionState("audio") != PermissionState.GRANTED) {
            requestPermissionForAlias("audio", call, "audioVoiceMsgCallback");
            return;
        }
        showVoiceNoteRecorder(call);
    }

    @PermissionCallback
    private void audioVoiceMsgCallback(PluginCall call) {
        if (getPermissionState("audio") == PermissionState.GRANTED) {
            showVoiceNoteRecorder(call);
        } else {
            resolveError(call, "sendVoiceMessage", "Microphone permission denied.");
        }
    }

    private void showVoiceNoteRecorder(PluginCall call) {
        String targetApp = call.getString("targetApp", "whatsapp").trim().toLowerCase();
        if (getActivity() == null) {
            resolveError(call, "sendVoiceMessage", "Activity unavailable.");
            return;
        }

        getActivity().runOnUiThread(() -> {
            try {
                File outFile = new File(getContext().getCacheDir(), "maya_voice_note.m4a");
                MediaRecorder recorder = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
                    ? new MediaRecorder(getContext())
                    : new MediaRecorder();

                recorder.setAudioSource(MediaRecorder.AudioSource.MIC);
                recorder.setOutputFormat(MediaRecorder.OutputFormat.MPEG_4);
                recorder.setAudioEncoder(MediaRecorder.AudioEncoder.AAC);
                recorder.setAudioEncodingBitRate(64000);
                recorder.setAudioSamplingRate(44100);
                recorder.setOutputFile(outFile.getAbsolutePath());
                recorder.prepare();
                recorder.start();

                new AlertDialog.Builder(getActivity())
                    .setTitle("🎙️ ভয়েস মেসেজ রেকর্ড হচ্ছে")
                    .setMessage("আপনার মেসেজ বলুন। বলা শেষ হলে 'পাঠান' চাপুন।")
                    .setCancelable(false)
                    .setPositiveButton("পাঠান", (d, w) -> {
                        try { recorder.stop(); } catch (Exception ignored) {}
                        recorder.release();
                        shareAudioFile(call, outFile, targetApp);
                    })
                    .setNegativeButton("বাতিল", (d, w) -> {
                        try { recorder.stop(); } catch (Exception ignored) {}
                        recorder.release();
                        resolveError(call, "sendVoiceMessage", "Voice message cancelled by user.");
                    })
                    .show();
            } catch (Exception e) {
                resolveError(call, "sendVoiceMessage", "Could not start voice recorder: " + e.getMessage());
            }
        });
    }

    private void shareAudioFile(PluginCall call, File audioFile, String targetApp) {
        try {
            Uri uri = FileProvider.getUriForFile(
                getContext(),
                getContext().getPackageName() + ".fileprovider",
                audioFile
            );

            Intent share = new Intent(Intent.ACTION_SEND);
            share.setType("audio/mp4");
            share.putExtra(Intent.EXTRA_STREAM, uri);
            share.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);

            if ("whatsapp".equals(targetApp) && isPackageInstalled("com.whatsapp")) {
                share.setPackage("com.whatsapp");
            } else if ("telegram".equals(targetApp) && isPackageInstalled("org.telegram.messenger")) {
                share.setPackage("org.telegram.messenger");
            }

            getContext().startActivity(Intent.createChooser(share, "ভয়েস মেসেজ পাঠান").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            resolveSuccess(call, "sendVoiceMessage", "Voice message recorded and opened share sheet.");
        } catch (Exception e) {
            resolveError(call, "sendVoiceMessage", "Failed sharing voice note: " + e.getMessage());
        }
    }

    @PluginMethod
    public void toggleFlashlight(PluginCall call) {
        boolean enable = Boolean.TRUE.equals(call.getBoolean("enable", true));
        try {
            CameraManager cm = (CameraManager) getContext().getSystemService(Context.CAMERA_SERVICE);
            if (cm == null) {
                resolveError(call, "toggleFlashlight", "Camera service unavailable.");
                return;
            }
            for (String id : cm.getCameraIdList()) {
                Boolean hasFlash = cm.getCameraCharacteristics(id)
                    .get(CameraCharacteristics.FLASH_INFO_AVAILABLE);
                if (Boolean.TRUE.equals(hasFlash)) {
                    cm.setTorchMode(id, enable);
                    resolveSuccess(call, "toggleFlashlight", enable ? "Torch turned on." : "Torch turned off.");
                    return;
                }
            }
            resolveError(call, "toggleFlashlight", "No flashlight found on this device.");
        } catch (Exception e) {
            resolveError(call, "toggleFlashlight", "Torch failed: " + e.getMessage());
        }
    }

    @PluginMethod
    public void setAlarm(PluginCall call) {
        int hour = call.getInt("hour", 7);
        int minute = call.getInt("minute", 0);
        String label = call.getString("label", "Maya Alarm");

        try {
            Intent intent = new Intent(AlarmClock.ACTION_SET_ALARM);
            intent.putExtra(AlarmClock.EXTRA_HOUR, hour);
            intent.putExtra(AlarmClock.EXTRA_MINUTES, minute);
            intent.putExtra(AlarmClock.EXTRA_MESSAGE, label);
            intent.putExtra(AlarmClock.EXTRA_SKIP_UI, false);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            resolveSuccess(call, "setAlarm", "Alarm set for " + hour + ":" + String.format(Locale.US, "%02d", minute));
        } catch (Exception e) {
            resolveError(call, "setAlarm", "Failed to set alarm: " + e.getMessage());
        }
    }

    @PluginMethod
    public void toggleFloatingBubble(PluginCall call) {
        boolean enable = Boolean.TRUE.equals(call.getBoolean("enable", true));
        Intent svc = new Intent(getContext(), MayaFloatingService.class);

        if (!enable) {
            getContext().stopService(svc);
            resolveSuccess(call, "toggleFloatingBubble", "Floating Maya HUD turned off.");
            return;
        }

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && !Settings.canDrawOverlays(getContext())) {
            try {
                Intent perm = new Intent(
                    Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                    Uri.parse("package:" + getContext().getPackageName())
                );
                perm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                getContext().startActivity(perm);
                resolveError(
                    call,
                    "toggleFloatingBubble",
                    "Please allow 'Display over other apps' permission for Maya AI, then tap turn on again."
                );
            } catch (Exception e) {
                resolveError(call, "toggleFloatingBubble", "Overlay permission needed: " + e.getMessage());
            }
            return;
        }

        registerHudListener();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            getContext().startForegroundService(svc);
        } else {
            getContext().startService(svc);
        }
        resolveSuccess(call, "toggleFloatingBubble", "Floating Maya HUD enabled!");
    }

    @PluginMethod
    public void startScreenScan(PluginCall call) {
        MediaProjectionManager mpm = (MediaProjectionManager) getContext().getSystemService(Context.MEDIA_PROJECTION_SERVICE);
        if (mpm == null) {
            resolveError(call, "startScreenScan", "Screen capture service unavailable.");
            return;
        }
        Intent captureIntent = mpm.createScreenCaptureIntent();
        startActivityForResult(call, captureIntent, "handleScreenCaptureResult");
    }

    @ActivityCallback
    private void handleScreenCaptureResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null) {
            resolveError(call, "startScreenScan", "Screen scan permission was cancelled.");
            return;
        }

        MayaScreenService.setFrameCallback(new MayaScreenService.FrameCallback() {
            @Override
            public void onFrame(String base64Jpeg) {
                JSObject payload = new JSObject();
                payload.put("imageBase64", base64Jpeg);
                notifyListeners("screenFrame", payload);
            }

            @Override
            public void onStopped() {}
        });

        Intent svc = new Intent(getContext(), MayaScreenService.class);
        svc.putExtra("resultCode", result.getResultCode());
        svc.putExtra("data", result.getData());
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            getContext().startForegroundService(svc);
        } else {
            getContext().startService(svc);
        }
        resolveSuccess(call, "startScreenScan", "Screen scan started!");
    }

    @PluginMethod
    public void stopScreenScan(PluginCall call) {
        MayaScreenService.setFrameCallback(null);
        getContext().stopService(new Intent(getContext(), MayaScreenService.class));
        resolveSuccess(call, "stopScreenScan", "Screen scan stopped.");
    }

    @PluginMethod
    public void copyToClipboard(PluginCall call) {
        String text = call.getString("text", "");
        if (text == null || text.trim().isEmpty()) {
            resolveError(call, "copyToClipboard", "Nothing to copy.");
            return;
        }
        if (getActivity() == null) {
            resolveError(call, "copyToClipboard", "Activity unavailable.");
            return;
        }
        getActivity().runOnUiThread(() -> {
            try {
                ClipboardManager cm = (ClipboardManager) getContext().getSystemService(Context.CLIPBOARD_SERVICE);
                if (cm != null) {
                    cm.setPrimaryClip(ClipData.newPlainText("Maya Solution", text));
                    resolveSuccess(call, "copyToClipboard", "Copied solution to clipboard!");
                } else {
                    resolveError(call, "copyToClipboard", "Clipboard unavailable.");
                }
            } catch (Exception e) {
                resolveError(call, "copyToClipboard", "Clipboard error: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void readClipboard(PluginCall call) {
        if (getActivity() == null) {
            resolveError(call, "readClipboard", "Activity unavailable.");
            return;
        }
        getActivity().runOnUiThread(() -> {
            try {
                ClipboardManager cm = (ClipboardManager) getContext().getSystemService(Context.CLIPBOARD_SERVICE);
                if (cm != null && cm.hasPrimaryClip() && cm.getPrimaryClip() != null && cm.getPrimaryClip().getItemCount() > 0) {
                    CharSequence cs = cm.getPrimaryClip().getItemAt(0).coerceToText(getContext());
                    String txt = cs != null ? cs.toString().trim() : "";
                    if (!txt.isEmpty()) {
                        JSObject ret = new JSObject();
                        ret.put("success", true);
                        ret.put("action", "readClipboard");
                        ret.put("text", txt);
                        ret.put("message", "Clipboard text read successfully.");
                        call.resolve(ret);
                        return;
                    }
                }
                resolveError(call, "readClipboard", "Clipboard is empty.");
            } catch (Exception e) {
                resolveError(call, "readClipboard", "Could not read clipboard: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void openSpecificSetting(PluginCall call) {
        String name = call.getString("settingName", "");
        String clean = name != null ? name.trim().toLowerCase() : "";

        String action;
        switch (clean) {
            case "wifi": action = Settings.ACTION_WIFI_SETTINGS; break;
            case "bluetooth": action = Settings.ACTION_BLUETOOTH_SETTINGS; break;
            case "display": action = Settings.ACTION_DISPLAY_SETTINGS; break;
            case "battery": action = Settings.ACTION_BATTERY_SAVER_SETTINGS; break;
            case "location": action = Settings.ACTION_LOCATION_SOURCE_SETTINGS; break;
            case "sound": action = Settings.ACTION_SOUND_SETTINGS; break;
            case "apps": action = Settings.ACTION_APPLICATION_SETTINGS; break;
            case "security": action = Settings.ACTION_SECURITY_SETTINGS; break;
            case "developer": action = Settings.ACTION_APPLICATION_DEVELOPMENT_SETTINGS; break;
            case "network": action = Settings.ACTION_WIRELESS_SETTINGS; break;
            default: action = Settings.ACTION_SETTINGS; break;
        }

        try {
            Intent intent = new Intent(action);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            resolveSuccess(call, "openSpecificSetting", "Opened " + (clean.isEmpty() ? "phone" : clean) + " settings.");
        } catch (Exception e) {
            resolveError(call, "openSpecificSetting", "Could not open setting: " + e.getMessage());
        }
    }

    private Map<String, String> findMatchingContacts(String queryName) {
        Map<String, String> matches = new LinkedHashMap<>();
        ContentResolver cr = getContext().getContentResolver();
        Cursor cursor = null;
        try {
            cursor = cr.query(
                ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
                new String[]{
                    ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME,
                    ContactsContract.CommonDataKinds.Phone.NUMBER
                },
                ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME + " LIKE ?",
                new String[]{ "%" + queryName + "%" },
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
            return matches;
        } catch (Exception e) {
            return null;
        } finally {
            if (cursor != null) cursor.close();
        }
    }

    private void resolveMultipleContacts(PluginCall call, String action, Map<String, String> matches) {
        JSArray arr = new JSArray();
        for (Map.Entry<String, String> entry : matches.entrySet()) {
            JSObject c = new JSObject();
            c.put("name", entry.getKey());
            c.put("phone", entry.getValue());
            arr.put(c);
        }
        JSObject ret = new JSObject();
        ret.put("success", false);
        ret.put("action", action);
        ret.put("error", "Multiple matching contacts found. Ask the user which one.");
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
            resolveSuccess(call, action, (hasCallPerm ? "Calling " : "Opened dialer for ") + label);
        } catch (Exception e) {
            resolveError(call, action, "Could not start call: " + e.getMessage());
        }
    }

    private boolean isPackageInstalled(String pkg) {
        try {
            getContext().getPackageManager().getPackageInfo(pkg, 0);
            return true;
        } catch (Exception e) {
            return false;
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
        } catch (Exception ignored) {}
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
