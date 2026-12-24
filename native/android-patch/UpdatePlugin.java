package __PKG__;

import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.graphics.Insets;
import android.net.Uri;
import android.os.Build;
import android.view.View;
import android.view.WindowInsets;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import androidx.core.content.FileProvider;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import org.json.JSONArray;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.ArrayList;
import java.util.List;

/**
 * 灯下 · 安卓原生小插件：
 * - 应用内更新：按顺序试多个下载源（jsDelivr 镜像 / GitHub Pages / GitHub Releases），边下边报进度，下完交给系统安装器；
 *   只允许 https，且域名必须在白名单里，最多跳转 6 次；
 * - 全面屏适配：读系统栏 / 挖孔的安全区尺寸（CSS px），按主题深浅切状态栏、导航栏图标颜色。
 */
@CapacitorPlugin(name = "DengxiaUpdate")
public class UpdatePlugin extends Plugin {

    @PluginMethod
    public void getInsets(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            try {
                View root = getActivity().getWindow().getDecorView();
                WindowInsets wi = root.getRootWindowInsets();
                int top = 0, bottom = 0, left = 0, right = 0;
                if (wi != null) {
                    if (Build.VERSION.SDK_INT >= 30) {
                        Insets i = wi.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout());
                        top = i.top;
                        bottom = i.bottom;
                        left = i.left;
                        right = i.right;
                    } else {
                        top = wi.getSystemWindowInsetTop();
                        bottom = wi.getSystemWindowInsetBottom();
                        left = wi.getSystemWindowInsetLeft();
                        right = wi.getSystemWindowInsetRight();
                    }
                }
                float d = getContext().getResources().getDisplayMetrics().density;
                JSObject ret = new JSObject();
                ret.put("top", Math.round(top / d));
                ret.put("bottom", Math.round(bottom / d));
                ret.put("left", Math.round(left / d));
                ret.put("right", Math.round(right / d));
                call.resolve(ret);
            } catch (Exception e) {
                call.reject(e.getMessage());
            }
        });
    }

    @PluginMethod
    public void setBars(PluginCall call) {
        boolean dark = Boolean.TRUE.equals(call.getBoolean("dark"));
        getActivity().runOnUiThread(() -> {
            try {
                WindowInsetsControllerCompat c = WindowCompat.getInsetsController(getActivity().getWindow(), getActivity().getWindow().getDecorView());
                c.setAppearanceLightStatusBars(!dark);
                c.setAppearanceLightNavigationBars(!dark);
                call.resolve();
            } catch (Exception e) {
                call.reject(e.getMessage());
            }
        });
    }

    private static boolean allowedHost(String host) {
        if (host == null) return false;
        String h = host.toLowerCase();
        return h.equals("github.com")
                || h.equals("api.github.com")
                || h.equals("objects.githubusercontent.com")
                || h.equals("release-assets.githubusercontent.com")
                || h.endsWith(".githubusercontent.com")
                || h.equals("firprome.github.io")
                || h.equals("cdn.jsdelivr.net")
                || h.equals("fastly.jsdelivr.net")
                || h.equals("gcore.jsdelivr.net");
    }

    private static URL safeUrl(URL base, String raw) throws Exception {
        URL url = base == null ? new URL(raw) : new URL(base, raw);
        String proto = url.getProtocol().toLowerCase();
        if (!proto.equals("https")) throw new Exception("只允许 https 下载");
        if (url.getHost().equalsIgnoreCase("raw.githubusercontent.com")) throw new Exception("跳到了国内较慢的 raw.githubusercontent.com，换下一个源");
        if (!allowedHost(url.getHost())) throw new Exception("下载地址不在允许的域名里");
        return url;
    }

    private void emitProgress(long received, long total, int pct) {
        try {
            JSObject d = new JSObject();
            d.put("received", received);
            d.put("total", total);
            d.put("percent", pct);
            getActivity().runOnUiThread(() -> notifyListeners("progress", d));
        } catch (Exception e) {
            // 汇报进度失败不影响下载
        }
    }

    // 从单个地址下载到 out；成功返回字节数，失败抛异常（带连接、静默、低速窗口与单源总时长四重超时，慢源自动换下一个）
    private long downloadOne(String raw, File out, int index, int count) throws Exception {
        long startAt = System.currentTimeMillis();
        URL cur = safeUrl(null, raw);
        HttpURLConnection conn = null;
        for (int hop = 0; ; hop++) {
            if (hop > 6) throw new Exception("跳转次数太多");
            if (System.currentTimeMillis() - startAt > 12000) throw new Exception("连接下载源超时，换下一个源");
            HttpURLConnection c = (HttpURLConnection) cur.openConnection();
            c.setInstanceFollowRedirects(false);
            c.setConnectTimeout(4000);
            c.setReadTimeout(10000);
            c.setRequestProperty("User-Agent", "DengxiaUpdater");
            if (cur.getHost().equalsIgnoreCase("api.github.com") && cur.getPath().contains("/releases/assets/")) {
                c.setRequestProperty("Accept", "application/octet-stream");
            }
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
                throw new Exception("HTTP " + code);
            }
            conn = c;
            break;
        }
        try {
            JSObject meta = new JSObject();
            meta.put("index", index);
            meta.put("count", count);
            meta.put("host", cur.getHost());
            getActivity().runOnUiThread(() -> notifyListeners("source", meta));
        } catch (Exception e) {
            // 忽略
        }
        long total = 0;
        long expected = conn.getContentLengthLong();
        long lastEmit = 0;
        int lastPct = -1;
        long streamStart = System.currentTimeMillis();
        long windowStart = streamStart;
        long windowBytes = 0;
        try (InputStream in = conn.getInputStream(); FileOutputStream fos = new FileOutputStream(out)) {
            byte[] buf = new byte[65536];
            int n;
            while ((n = in.read(buf)) > 0) {
                fos.write(buf, 0, n);
                total += n;
                windowBytes += n;
                long now = System.currentTimeMillis();
                if (now - streamStart > 30000) throw new Exception("下载超时（单源超过 30 秒），换下一个源");
                long winMs = now - windowStart;
                if (winMs >= 8000) {
                    long kbps = (windowBytes * 1000L) / (winMs * 1024L);
                    if (kbps < 50) throw new Exception("下载太慢（约 " + kbps + " KB/s），自动换下一个源");
                    windowStart = now;
                    windowBytes = 0;
                }
                if (now - lastEmit > 200) {
                    if (expected > 0) {
                        int pct = (int) Math.min(99, total * 100 / expected);
                        if (pct > lastPct) {
                            lastPct = pct;
                            lastEmit = now;
                            emitProgress(total, expected, pct);
                        }
                    } else {
                        lastEmit = now;
                        emitProgress(total, 0, -1);
                    }
                }
            }
        } finally {
            conn.disconnect();
        }
        if (total < 1024 * 100) throw new Exception("下载的文件太小，不像安装包");
        return total;
    }

    // 镜像可能有缓存：读一下刚下好的 APK 的 versionCode，比目标旧就丢掉换下一个源
    private void checkFresh(File apk, int expectCode) throws Exception {
        if (expectCode <= 0) return;
        PackageInfo pi = null;
        try {
            PackageManager pm = getContext().getPackageManager();
            if (Build.VERSION.SDK_INT >= 33) {
                pi = pm.getPackageArchiveInfo(apk.getAbsolutePath(), PackageManager.PackageInfoFlags.of(0));
            } else {
                pi = pm.getPackageArchiveInfo(apk.getAbsolutePath(), 0);
            }
        } catch (Exception e) {
            return; // 解析不了就不拦，交给系统安装器校验
        }
        if (pi == null) return;
        long vc = Build.VERSION.SDK_INT >= 28 ? pi.getLongVersionCode() : pi.versionCode;
        if (vc < expectCode) throw new Exception("镜像还是旧版（" + vc + " < " + expectCode + "）");
    }

    @PluginMethod
    public void downloadAndInstall(PluginCall call) {
        final List<String> urls = new ArrayList<>();
        final int expectCode = call.getData().optInt("code", 0);
        try {
            JSONArray list = call.getArray("urls");
            if (list != null) {
                for (int i = 0; i < list.length(); i++) {
                    String s = list.optString(i, null);
                    if (s != null && !s.isEmpty()) urls.add(s);
                }
            }
        } catch (Exception e) {
            // 忽略，后面再看单地址
        }
        String single = call.getString("url");
        if (urls.isEmpty() && single != null) urls.add(single);
        if (urls.isEmpty()) {
            call.reject("缺少下载地址");
            return;
        }
        new Thread(() -> {
            try {
                File dir = new File(getContext().getExternalFilesDir(null), "apk");
                if (!dir.exists() && !dir.mkdirs()) throw new Exception("没法创建下载目录");
                File out = new File(dir, "dengxia.apk");
                Exception lastErr = null;
                boolean ok = false;
                for (int i = 0; i < urls.size(); i++) {
                    try {
                        downloadOne(urls.get(i), out, i, urls.size());
                        checkFresh(out, expectCode);
                        ok = true;
                        break;
                    } catch (Exception e) {
                        lastErr = e;
                        if (out.exists()) { try { out.delete(); } catch (Exception ignore) {} }
                    }
                }
                if (!ok) {
                    String why = lastErr == null ? "未知原因" : lastErr.getMessage();
                    throw new Exception("所有下载源都连不上（最后一条：" + why + "）");
                }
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
                call.reject(e.getMessage());
            }
        }).start();
    }
}
