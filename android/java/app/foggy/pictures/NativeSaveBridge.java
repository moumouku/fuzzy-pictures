package app.foggy.pictures;

import android.content.ContentValues;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.MediaStore;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import org.json.JSONObject;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Bounded streaming saves. Only committed MediaStore entries are reported as saved. */
public final class NativeSaveBridge {
    private final MainActivity activity;
    private final WebView web;
    private final ExecutorService io = Executors.newSingleThreadExecutor();
    private Task active;
    private SavedImage lastSaved;
    private static final String ALBUM = "DCIM/雾图";
    private static final class SavedImage {
        final String id, mime, folder;
        final Uri uri;
        SavedImage(String id, String mime, Uri uri, String folder) {
            this.id = id; this.mime = mime; this.uri = uri; this.folder = folder;
        }
    }
    private volatile boolean destroyed;
    private static final class Task {
        String id, name, mime, destination;
        File file;
        OutputStream stream;
        long bytes;
        boolean finished;
        volatile boolean cancelled;
    }
    NativeSaveBridge(MainActivity activity, WebView web) {
        this.activity = activity;
        this.web = web;
        // Interrupted saves are private cache files, never visible in the gallery.
        File[] stale = activity.getCacheDir().listFiles((dir, name) -> name.startsWith("foggy-save-"));
        if (stale != null) for (File file : stale) file.delete();
    }
    @JavascriptInterface public synchronized String getCapabilities() {
        if (!activity.trustedPage() || destroyed) return "{}";
        return "{\"gallery\":true,\"documents\":true}";
    }
    @JavascriptInterface public synchronized String beginSave(String id, String name, String mime, String destination) {
        if (!activity.trustedPage() || destroyed) return "页面已关闭，请重新打开应用。";
        String error = SaveValidation.requestError(id, name, mime, destination);
        if (!error.isEmpty()) return error;
        if (active != null) return "已有保存任务，请先完成或取消。";
        try {
            Task task = new Task();
            task.id = id; task.name = name; task.mime = mime; task.destination = destination;
            task.file = File.createTempFile("foggy-save-", ".tmp", activity.getCacheDir());
            task.stream = new FileOutputStream(task.file);
            active = task;
            return "";
        } catch (Exception failure) { return "无法准备保存，请检查设备剩余空间。"; }
    }
    @JavascriptInterface public synchronized String appendSave(String id, String chunk) {
        if (!activity.trustedPage() || destroyed || active == null || !active.id.equals(id)
                || active.finished || active.cancelled) return "保存任务已取消。";
        try {
            int count = SaveValidation.decodedLength(chunk);
            if (active.bytes + count > SaveValidation.MAX_BYTES) throw new IllegalArgumentException();
            byte[] bytes = Base64.decode(chunk, Base64.NO_WRAP);
            if (active.bytes == 0 && !SaveValidation.matchesSignature(active.mime, bytes, bytes.length)) {
                throw new IllegalArgumentException();
            }
            active.stream.write(bytes);
            active.bytes += bytes.length;
            return "";
        } catch (Exception failure) {
            cancelSave(id);
            return "图片写入失败或图片过大，请检查设备空间后重试。";
        }
    }
    @JavascriptInterface public synchronized void finishSave(String id) {
        if (!activity.trustedPage() || destroyed || active == null || !active.id.equals(id)
                || active.finished || active.cancelled) return;
        Task task = active;
        try {
            task.stream.close(); task.stream = null;
            if (task.bytes == 0) throw new IllegalArgumentException();
            task.finished = true;
            if ("gallery".equals(task.destination)) {
                if (Build.VERSION.SDK_INT >= 29) io.execute(() -> publishGallery(task));
                else activity.runOnUiThread(() -> activity.requestGalleryPermission());
            }
            else activity.runOnUiThread(() -> {
                if (task.cancelled || destroyed) return;
                Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType(task.mime);
                intent.putExtra(Intent.EXTRA_TITLE, task.name);
                try { activity.startActivityForResult(intent, MainActivity.SAVE_DOCUMENT); }
                catch (RuntimeException missing) { complete(task, false, false, "系统没有可用的文件保存窗口，请使用保存到相册。", null); }
            });
        } catch (Exception failure) { complete(task, false, false, "图片保存失败，请重试。", null); }
    }
    @JavascriptInterface public synchronized void cancelSave(String id) {
        if (active != null && active.id.equals(id)) cancelTask(active);
    }
    synchronized boolean cancelPending() {
        if (active == null) return false;
        Task task = active;
        cancelTask(task);
        send(task.id, false, true, "已取消保存。", null);
        return true;
    }
    synchronized void documentResult(Uri uri) {
        Task task = active;
        if (task == null || task.cancelled || !"documents".equals(task.destination) || !task.finished) return;
        if (uri == null) { complete(task, false, true, "已取消保存。", null); return; }
        io.execute(() -> {
            boolean success = false;
            try {
                copy(task, uri);
                success = !task.cancelled;
                if (success) {
                    remember(task, uri, null);
                    complete(task, true, false, "已保存到你选择的位置，可点下方按钮查看图片。", task.name);
                }
            } catch (Exception failure) {
                complete(task, false, false, "保存失败，请检查所选位置的权限和剩余空间。", null);
            } finally {
                if (!success) try { android.provider.DocumentsContract.deleteDocument(activity.getContentResolver(), uri); } catch (Exception ignored) {}
                cleanup(task);
            }
        });
    }
    private void publishGallery(Task task) {
        Uri uri = null;
        boolean published = false;
        try {
            if (task.cancelled) return;
            ContentValues values = new ContentValues();
            values.put(MediaStore.Images.Media.DISPLAY_NAME, task.name);
            values.put(MediaStore.Images.Media.MIME_TYPE, task.mime);
            values.put(MediaStore.Images.Media.RELATIVE_PATH, ALBUM);
            values.put(MediaStore.Images.Media.DATE_TAKEN, System.currentTimeMillis());
            values.put(MediaStore.Images.Media.IS_PENDING, 1);
            uri = activity.getContentResolver().insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values);
            if (uri == null) throw new IllegalStateException();
            copy(task, uri);
            synchronized (this) {
                if (task.cancelled || destroyed) return;
                ContentValues ready = new ContentValues();
                ready.put(MediaStore.Images.Media.IS_PENDING, 0);
                if (activity.getContentResolver().update(uri, ready, null, null) != 1) throw new IllegalStateException();
                published = true;
                String location = "内部存储 / DCIM / 雾图";
                try (android.database.Cursor cursor = activity.getContentResolver().query(uri,
                        new String[]{MediaStore.Images.Media.DISPLAY_NAME}, null, null, null)) {
                    if (cursor != null && cursor.moveToFirst()) location += "/" + cursor.getString(0);
                } catch (Exception ignored) { /* The album is still known if a provider omits its name. */ }
                remember(task, uri, ALBUM);
                complete(task, true, false, "已保存到系统相册的“雾图”相册。点击下方按钮可直接查看。", location);
            }
        } catch (Exception failure) {
            complete(task, false, false, "保存到相册失败，请检查设备空间，或尝试另存为文件。", null);
        } finally {
            if (!published && uri != null) try { activity.getContentResolver().delete(uri, null, null); } catch (Exception ignored) {}
            cleanup(task);
        }
    }
    synchronized void galleryPermissionResult(boolean granted) {
        Task task = active;
        if (task == null || task.cancelled || !task.finished || !"gallery".equals(task.destination)) return;
        if (!granted) {
            complete(task, false, false, "保存到相册需要存储权限。请允许权限；若已拒绝，请到系统设置的应用权限中开启后重试。", null);
            return;
        }
        io.execute(() -> publishLegacyGallery(task));
    }
    private void publishLegacyGallery(Task task) {
        File image = null;
        Uri uri = null;
        boolean published = false;
        try {
            File album = new File(android.os.Environment.getExternalStoragePublicDirectory(android.os.Environment.DIRECTORY_DCIM), "雾图");
            if (!album.isDirectory() && !album.mkdirs()) throw new IllegalStateException();
            String base = task.name.substring(0, task.name.lastIndexOf('.'));
            String extension = task.name.substring(task.name.lastIndexOf('.'));
            for (int i = 0; i < 1000; i++) {
                File candidate = new File(album, base + (i == 0 ? "" : "-" + i) + extension);
                if (candidate.createNewFile()) { image = candidate; break; }
            }
            if (image == null) throw new IllegalStateException();
            copy(task, Uri.fromFile(image));
            synchronized (this) {
                if (task.cancelled || destroyed) return;
                ContentValues values = new ContentValues();
                values.put(MediaStore.Images.Media.DATA, image.getAbsolutePath());
                values.put(MediaStore.Images.Media.DISPLAY_NAME, image.getName());
                values.put(MediaStore.Images.Media.MIME_TYPE, task.mime);
                values.put(MediaStore.Images.Media.DATE_TAKEN, System.currentTimeMillis());
                uri = activity.getContentResolver().insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values);
                if (uri == null) throw new IllegalStateException();
                published = true;
                remember(task, uri, ALBUM);
                complete(task, true, false, "已保存到系统相册的“雾图”相册。点击下方按钮可直接查看。", "内部存储 / DCIM / 雾图 / " + image.getName());
            }
            android.media.MediaScannerConnection.scanFile(activity, new String[]{image.getAbsolutePath()}, new String[]{task.mime}, null);
        } catch (Exception failure) {
            complete(task, false, false, "保存到相册失败，请检查存储权限和设备空间后重试。", null);
        } finally {
            if (!published) {
                if (uri != null) try { activity.getContentResolver().delete(uri, null, null); } catch (Exception ignored) {}
                if (image != null) image.delete();
            }
            cleanup(task);
        }
    }
    private synchronized void remember(Task task, Uri uri, String folder) {
        if (!task.cancelled && !destroyed && active == task) lastSaved = new SavedImage(task.id, task.mime, uri, folder);
    }
    @JavascriptInterface public synchronized String openSavedImage(String id) {
        if (!activity.trustedPage() || destroyed || lastSaved == null || !lastSaved.id.equals(id)) return "没有可查看的已保存图片，请先保存到相册。";
        SavedImage image = lastSaved;
        activity.runOnUiThread(() -> view(image.uri, image.mime, image.id));
        return "";
    }
    @JavascriptInterface public synchronized String openSavedFolder(String id) {
        if (!activity.trustedPage() || destroyed || lastSaved == null || !lastSaved.id.equals(id)
                || lastSaved.folder == null || Build.VERSION.SDK_INT < 26) return "请在文件管理中打开：内部存储 → DCIM → 雾图。";
        SavedImage image = lastSaved;
        activity.runOnUiThread(() -> {
            Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
            intent.addCategory(Intent.CATEGORY_OPENABLE);
            intent.setType("image/*");
            intent.putExtra(android.provider.DocumentsContract.EXTRA_INITIAL_URI,
                    android.provider.DocumentsContract.buildDocumentUri("com.android.externalstorage.documents", "primary:" + image.folder));
            try { activity.startActivityForResult(intent, MainActivity.VIEW_SAVED_FOLDER); }
            catch (RuntimeException missing) { openError(image.id, "系统无法打开保存文件夹。请点“查看刚保存的图片”，或在文件管理中打开：内部存储 → DCIM → 雾图。"); }
        });
        return "";
    }
    void viewSelectedImage(Uri uri) {
        if (uri == null || destroyed) return;
        String mime = activity.getContentResolver().getType(uri);
        if (mime == null || !mime.startsWith("image/")) return;
        SavedImage saved;
        synchronized (this) { saved = lastSaved; }
        view(uri, mime, saved == null ? "" : saved.id);
    }
    private void view(Uri uri, String mime, String id) {
        if (destroyed) return;
        Intent intent = new Intent(Intent.ACTION_VIEW).setDataAndType(uri, mime);
        intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        intent.setClipData(android.content.ClipData.newRawUri("雾图已保存图片", uri));
        try { activity.startActivity(intent); }
        catch (RuntimeException missing) { openError(id, "图片已经保存，但系统没有可用的图片查看器。请在文件管理中打开：内部存储 → DCIM → 雾图。"); }
    }
    private void openError(String id, String message) {
        try {
            JSONObject detail = new JSONObject(); detail.put("id", id); detail.put("message", message);
            if (!destroyed) web.evaluateJavascript("window.dispatchEvent(new CustomEvent('foggy-open-result',{detail:" + detail + "}))", null);
        } catch (Exception ignored) {}
    }
    private void copy(Task task, Uri uri) throws Exception {
        try (InputStream input = new FileInputStream(task.file);
             OutputStream output = activity.getContentResolver().openOutputStream(uri, "w")) {
            if (output == null) throw new IllegalStateException();
            byte[] buffer = new byte[64 * 1024];
            int count;
            while ((count = input.read(buffer)) != -1) {
                if (task.cancelled || destroyed) throw new InterruptedException();
                output.write(buffer, 0, count);
            }
            output.flush();
        }
    }
    private synchronized void complete(Task task, boolean ok, boolean cancelled, String message, String location) {
        if (active != task || task.cancelled || destroyed) return;
        active = null;
        send(task.id, ok, cancelled, message, location);
        cleanup(task);
    }
    private void send(String id, boolean ok, boolean cancelled, String message, String location) {
        try {
            JSONObject value = new JSONObject();
            value.put("id", id); value.put("ok", ok); value.put("cancelled", cancelled);
            value.put("message", message); if (location != null) value.put("location", location);
            boolean canOpen = ok && lastSaved != null && lastSaved.id.equals(id);
            value.put("canOpenImage", canOpen);
            value.put("canOpenFolder", canOpen && lastSaved.folder != null && Build.VERSION.SDK_INT >= 26);
            String script = "window.dispatchEvent(new CustomEvent('foggy-save-result',{detail:" + value + "}))";
            activity.runOnUiThread(() -> {
                if (!destroyed && activity.trustedPage()) web.evaluateJavascript(script, null);
            });
        } catch (Exception ignored) {}
    }
    private void cancelTask(Task task) {
        task.cancelled = true;
        if (active == task) active = null;
        cleanup(task);
    }
    private void cleanup(Task task) {
        if (task.stream != null) try { task.stream.close(); task.stream = null; } catch (Exception ignored) {}
        if (task.file != null) task.file.delete();
    }
    synchronized void destroy() {
        destroyed = true;
        if (active != null) cancelTask(active);
        io.shutdown();
    }
}
