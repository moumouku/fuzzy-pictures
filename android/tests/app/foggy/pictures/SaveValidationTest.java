package app.foggy.pictures;

import java.util.Base64;

/** Host-JDK checks for the input limits used at the Android bridge boundary. */
public final class SaveValidationTest {
    private static void require(boolean condition) {
        if (!condition) throw new AssertionError("Save validation check failed");
    }
    private static void invalidChunk(String value) {
        try { SaveValidation.decodedLength(value); }
        catch (IllegalArgumentException expected) { return; }
        throw new AssertionError("Invalid base64 accepted");
    }
    public static void main(String[] args) {
        require(SaveValidation.requestError("save_1", "照片 [1]-已处理.png", "image/png", "gallery").isEmpty());
        require(SaveValidation.requestError("save_1", "照片.jpg", "image/jpeg", "documents").isEmpty());
        require(!SaveValidation.requestError("save_1", "../private.png", "image/png", "gallery").isEmpty());
        require(!SaveValidation.requestError("save_1", "wrong.jpg", "image/png", "gallery").isEmpty());
        require(!SaveValidation.requestError("save_1", "test.png", "image/svg+xml", "gallery").isEmpty());
        require(!SaveValidation.requestError("save_1", "test.png", "image/png", "external").isEmpty());
        require(!SaveValidation.validId("bad'js"));
        require(SaveValidation.decodedLength("Zg==") == 1);
        require(SaveValidation.decodedLength("Zm8=") == 2);
        require(SaveValidation.decodedLength("Zm9v") == 3);
        byte[] full = new byte[SaveValidation.CHUNK_BYTES];
        require(SaveValidation.decodedLength(Base64.getEncoder().encodeToString(full)) == full.length);
        invalidChunk(Base64.getEncoder().encodeToString(new byte[SaveValidation.CHUNK_BYTES + 1]));
        invalidChunk("Zg=!"); invalidChunk("Zg=\n"); invalidChunk("Zh=="); invalidChunk("Zm9="); invalidChunk("====");
        byte[] png = {(byte)137,80,78,71,13,10,26,10};
        byte[] jpeg = {(byte)255,(byte)216,(byte)255};
        require(SaveValidation.matchesSignature("image/png", png, png.length));
        require(SaveValidation.matchesSignature("image/jpeg", jpeg, jpeg.length));
        require(!SaveValidation.matchesSignature("image/png", jpeg, jpeg.length));
        System.out.println("Android save validation: PASS (names, MIME, chunk bounds, padding, file signatures)");
    }
}
