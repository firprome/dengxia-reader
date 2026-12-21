package __PKG__;

import android.content.Intent;
import android.net.Uri;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import androidx.core.content.FileProvider;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * 灯下 · 应用内更新：从 GitHub Releases 下载新 APK，然后交给系统安装器。
 * 只允许 https 且域名必须是 GitHub 相关的几个，最多跳转 5 次。
 */
@CapacitorPlugin(name = "DengxiaUpdate")
public class UpdatePlugin extends Plugin {

    private static boolean allowedHost(String host) {
        if (host == null) return false;
        String h = host.toLowerCase();
        return h.equals("github.com")
                || h.equals("api.github.com")
                || h.equals("objects.githubusercontent.com")
                || h.equals("release-assets.githubusercontent.com")
                || h.endsWith(".githubusercontent.com");
    }

    private static URL safeUrl(URL base, String raw) throws Exception {
        URL url = base == null ? new URL(raw) : new URL(base, raw);
        String proto = url.getProtocol().toLowerCase();
        if (!proto.equals("https")) throw new Exception("只允许 https 下载");
        if (!allowedHost(url.getHost())) throw new Exception("下载地址不在允许的域名里");
        return url;
    }

    @PluginMethod
    public void downloadAndInstall(PluginCall call) {
        final String raw = call.getString("url");
        if (raw == null) {
            call.reject("缺少下载地址");
            return;
        }
        new Thread(() -> {
            HttpURLConnection conn = null;
            try {
                URL cur = safeUrl(null, raw);
                for (int hop = 0; ; hop++) {
                    if (hop > 5) throw new Exception("跳转次数太多");
                    HttpURLConnection c = (HttpURLConnection) cur.openConnection();
                    c.setInstanceFollowRedirects(false);
                    c.setConnectTimeout(15000);
                    c.setReadTimeout(60000);
                    c.setRequestProperty("User-Agent", "DengxiaUpdater");
                    int code = c.getResponseCode();
                    if (code == 301 || code == 302 || code == 303 || code == 307 || code == 308) {
                        String loc = c.getHeaderField("Location");
                        c.disconnect();
                        if (loc == null) throw new Exception("跳转地址缺失");
                        cur = safeUrl(cur, loc);
                        continue;
                    }
                    if (code != 200) {
                        c.disconnect();
                        throw new Exception("下载失败（HTTP " + code + "）");
                    }
                    conn = c;
                    break;
                }
                File dir = new File(getContext().getExternalFilesDir(null), "apk");
                if (!dir.exists() && !dir.mkdirs()) throw new Exception("没法创建下载目录");
                File out = new File(dir, "dengxia.apk");
                long total = 0;
                try (InputStream in = conn.getInputStream(); FileOutputStream fos = new FileOutputStream(out)) {
                    byte[] buf = new byte[65536];
                    int n;
                    while ((n = in.read(buf)) > 0) {
                        fos.write(buf, 0, n);
                        total += n;
                    }
                } finally {
                    conn.disconnect();
                }
                if (total < 1024 * 100) throw new Exception("下载的文件太小，不像安装包");
                Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", out);
                Intent it = new Intent(Intent.ACTION_VIEW);
                it.setDataAndType(uri, "application/vnd.android.package-archive");
                it.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                getActivity().runOnUiThread(() -> {
                    try {
                        getContext().startActivity(it);
                        call.resolve();
                    } catch (Exception e) {
                        call.reject("打不开系统安装器：" + e.getMessage());
                    }
                });
            } catch (Exception e) {
                if (conn != null) conn.disconnect();
                call.reject("更新失败：" + e.getMessage());
            }
        }).start();
    }
}
