package nl.valkyrys.app;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;

import java.io.File;
import java.io.FileNotFoundException;

/**
 * Lets another app read ONE file of the app's store folder when the app hands it over (open in a viewer, share to a mail app).
 * Not exported: only a file the app itself passed on, with a read grant, can be read. content://nl.valkyrys.app.files/<path in the store>
 */
public class FilesProvider extends ContentProvider {
    static final String AUTHORITY = "nl.valkyrys.app.files";

    File file(Uri uri) throws FileNotFoundException {
        String path = uri.getPath();
        File root = new File(getContext().getFilesDir(), "store");
        File f = MainActivity.inStore(root, path == null ? "" : path.replaceFirst("^/+", ""));
        if (f == null || !f.isFile()) throw new FileNotFoundException(String.valueOf(path));
        return f;
    }

    @Override public boolean onCreate() { return true; }

    @Override
    public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        if (mode != null && !mode.equals("r")) throw new FileNotFoundException("read only");
        return ParcelFileDescriptor.open(file(uri), ParcelFileDescriptor.MODE_READ_ONLY);
    }

    @Override
    public Cursor query(Uri uri, String[] projection, String selection, String[] args, String sort) {
        File f;
        try { f = file(uri); } catch (FileNotFoundException e) { return null; }
        String[] cols = projection != null ? projection : new String[]{OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE};
        Object[] row = new Object[cols.length];
        for (int i = 0; i < cols.length; i++) row[i] = OpenableColumns.DISPLAY_NAME.equals(cols[i]) ? f.getName() : OpenableColumns.SIZE.equals(cols[i]) ? (Object) f.length() : null;
        MatrixCursor c = new MatrixCursor(cols, 1);
        c.addRow(row);
        return c;
    }

    @Override
    public String getType(Uri uri) { try { return MainActivity.mimeOf(file(uri).getName()); } catch (FileNotFoundException e) { return null; } }

    @Override public Uri insert(Uri uri, ContentValues values) { return null; }
    @Override public int delete(Uri uri, String selection, String[] args) { return 0; }
    @Override public int update(Uri uri, ContentValues values, String selection, String[] args) { return 0; }
}
