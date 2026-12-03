package app.foggy.pictures;

import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.regex.Pattern;

/** Pure Java protocol bounds; also checked by the host JDK before packaging. */
final class SaveValidation {
    static final int CHUNK_BYTES = 192 * 1024;
    static final int CHUNK_BASE64_CHARS = CHUNK_BYTES / 3 * 4;
    static final long MAX_BYTES = 128L * 1024 * 1024;
    private static final Pattern ID = Pattern.compile("[A-Za-z0-9_-]{1,80}");
    private static boolean invalidName(String name) {
        for (int i = 0; i < name.length(); i++) {
            char c = name.charAt(i);
            if (Character.isISOControl(c) || "<>:\"/|?*".indexOf(c) >= 0 || c == 92) return true;
        }
        return false;
    }

    private SaveValidation() {}

    static boolean validId(String id) {
        return id != null && id.length() <= 80 && ID.matcher(id).matches();
    }

    static String requestError(String id, String name, String mime, String destination) {
        if (!validId(id)) return "保存任务编号无效。";
        if (!"gallery".equals(destination) && !"documents".equals(destination)) {
            return "不支持这个保存位置。";
        }
        if (!"image/png".equals(mime) && !"image/jpeg".equals(mime)) {
            return "仅支持保存 PNG 或 JPEG 图片。";
        }
        if (name == null || name.length() == 0 || name.length() > 128
                || !name.equals(name.trim()) || name.startsWith(".")
                || name.contains("..") || invalidName(name)
                || name.getBytes(StandardCharsets.UTF_8).length > 240) {
            return "图片文件名无效，请使用简短的中文、字母或数字文件名。";
        }
        String lower = name.toLowerCase(Locale.ROOT);
        if (("image/png".equals(mime) && !lower.endsWith(".png"))
                || ("image/jpeg".equals(mime)
                && !lower.endsWith(".jpg") && !lower.endsWith(".jpeg"))) {
            return "文件名后缀与图片格式不一致。";
        }
        return "";
    }

    /** Reject whitespace, URL-safe/data-URL forms, noncanonical padding and oversized chunks. */
    static int decodedLength(String chunk) {
        if (chunk == null || chunk.length() == 0 || chunk.length() > CHUNK_BASE64_CHARS
                || chunk.length() % 4 != 0) {
            throw new IllegalArgumentException("图片数据块大小无效，每块最多 192 KiB。 ");
        }
        int length = chunk.length();
        int padding = chunk.charAt(length - 1) == '=' ? 1 : 0;
        if (chunk.charAt(length - 2) == '=') padding++;
        int lastValue = 0;
        for (int i = 0; i < length - padding; i++) {
            lastValue = value(chunk.charAt(i));
            if (lastValue < 0) throw new IllegalArgumentException("图片数据块不是有效的 Base64。 ");
        }
        if ((padding == 1 && (lastValue & 3) != 0)
                || (padding == 2 && (lastValue & 15) != 0)) {
            throw new IllegalArgumentException("图片数据块的 Base64 补位无效。 ");
        }
        return length / 4 * 3 - padding;
    }

    private static int value(char c) {
        if (c >= 'A' && c <= 'Z') return c - 'A';
        if (c >= 'a' && c <= 'z') return c - 'a' + 26;
        if (c >= '0' && c <= '9') return c - '0' + 52;
        if (c == '+') return 62;
        if (c == '/') return 63;
        return -1;
    }

    static boolean matchesSignature(String mime, byte[] bytes, int count) {
        if ("image/jpeg".equals(mime)) {
            return count >= 3 && (bytes[0] & 255) == 255
                    && (bytes[1] & 255) == 216 && (bytes[2] & 255) == 255;
        }
        int[] signature = {137, 80, 78, 71, 13, 10, 26, 10};
        if (!"image/png".equals(mime) || count < signature.length) return false;
        for (int i = 0; i < signature.length; i++) {
            if ((bytes[i] & 255) != signature[i]) return false;
        }
        return true;
    }
}
