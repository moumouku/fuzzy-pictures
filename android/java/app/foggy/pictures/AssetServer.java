package app.foggy.pictures;

import android.content.res.AssetManager;
import android.net.Uri;
import android.webkit.WebResourceResponse;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

/** App-owned HTTPS virtual origin, backed exclusively by APK assets (no socket/server). */
final class AssetServer {
    static final String ORIGIN = "https://appassets.androidplatform.net";
    static final String HOME = ORIGIN + "/index.html";
    private final AssetManager assets;

    AssetServer(AssetManager assets) {
        this.assets = assets;
    }

    static boolean isLocal(Uri uri) {
        return uri != null && "https".equals(uri.getScheme())
                && "appassets.androidplatform.net".equals(uri.getHost())
                && (uri.getPort() == -1 || uri.getPort() == 443)
                && uri.getUserInfo() == null;
    }

    static boolean isDocument(Uri uri) {
        return isLocal(uri) && ("/".equals(uri.getPath()) || "/index.html".equals(uri.getPath()));
    }

    static boolean isDocument(String url) {
        return url != null && isDocument(Uri.parse(url));
    }

    WebResourceResponse respond(Uri uri, String method) {
        if (!isLocal(uri) || !"GET".equals(method)) return error(403, "Forbidden");
        String path = uri.getPath();
        if (path == null || !path.startsWith("/") || path.indexOf('\\') >= 0
                || path.indexOf('\0') >= 0 || path.indexOf('%') >= 0) {
            return error(403, "Forbidden");
        }
        if ("/".equals(path)) path = "/index.html";
        for (String segment : path.split("/")) {
            if ("..".equals(segment) || ".".equals(segment)) return error(403, "Forbidden");
        }
        try {
            InputStream stream = assets.open("web" + path, AssetManager.ACCESS_STREAMING);
            return new WebResourceResponse(mime(path), "UTF-8", 200, "OK", headers(), stream);
        } catch (IOException missing) {
            return error(404, "Not Found");
        }
    }

    private static WebResourceResponse error(int code, String reason) {
        return new WebResourceResponse("text/plain", "UTF-8", code, reason, headers(),
                new ByteArrayInputStream(new byte[0]));
    }

    private static Map<String, String> headers() {
        Map<String, String> headers = new HashMap<>();
        // libheif's bundled local decoder uses Function/eval. No remote scripts or frames exist.
        headers.put("Content-Security-Policy", "default-src 'none'; "
                + "script-src 'self' blob: 'unsafe-eval'; style-src 'self' 'unsafe-inline'; "
                + "img-src 'self' blob: data:; worker-src 'self' blob:; child-src 'self' blob:; "
                + "connect-src 'self' blob: data:; font-src 'self' data:; "
                + "frame-src 'none'; frame-ancestors 'none'; object-src 'none'; "
                + "base-uri 'none'; form-action 'none'");
        headers.put("Cross-Origin-Opener-Policy", "same-origin");
        headers.put("Cross-Origin-Embedder-Policy", "require-corp");
        headers.put("Cross-Origin-Resource-Policy", "same-origin");
        headers.put("X-Content-Type-Options", "nosniff");
        headers.put("Referrer-Policy", "no-referrer");
        headers.put("Cache-Control", "no-store");
        return headers;
    }

    private static String mime(String path) {
        String lower = path.toLowerCase(Locale.ROOT);
        if (lower.endsWith(".html")) return "text/html";
        if (lower.endsWith(".js") || lower.endsWith(".mjs")) return "application/javascript";
        if (lower.endsWith(".css")) return "text/css";
        if (lower.endsWith(".svg")) return "image/svg+xml";
        if (lower.endsWith(".png")) return "image/png";
        if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
        if (lower.endsWith(".webp")) return "image/webp";
        if (lower.endsWith(".wasm")) return "application/wasm";
        if (lower.endsWith(".json") || lower.endsWith(".map")) return "application/json";
        if (lower.endsWith(".woff2")) return "font/woff2";
        if (lower.endsWith(".woff")) return "font/woff";
        if (lower.endsWith(".ico")) return "image/x-icon";
        return "application/octet-stream";
    }
}
