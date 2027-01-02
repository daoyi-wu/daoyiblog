package fun.wudaoyi.blog;

import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    // 供网页在 App 内调用：用系统 Intent 把链接交给用户手机默认浏览器打开，
    // 而不是留在 App 的 WebView 里（同源链接如 /atlas/ 也必须走外部浏览器）。
    public static class NativeBridge {
        private final MainActivity activity;

        NativeBridge(MainActivity activity) {
            this.activity = activity;
        }

        @JavascriptInterface
        public void openInBrowser(String url) {
            if (url == null) return;
            if (!url.startsWith("https://") && !url.startsWith("http://")) return;
            activity.runOnUiThread(() -> {
                try {
                    activity.startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
                } catch (Exception ignored) {
                    // 手机上没有可处理该链接的浏览器时，安静失败，不影响 App 内操作
                }
            });
        }
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView != null) {
            webView.addJavascriptInterface(new NativeBridge(this), "DaoYiNative");
        }

        // 安全区完全交给 Capacitor 9 的 SystemBars 插件处理：
        // 新版 WebView 把系统栏 insets 透传给页面，页面用 CSS env(safe-area-inset-*) 留白；
        // 旧版 WebView 由 Capacitor 在原生侧补 padding。这里不再自己给 WebView 加 padding，避免两套逻辑打架。

        // 系统返回键：先把网页自己的历史（二级 / 三级页、列表、首页）逐层退掉，退无可退才退出 App。
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView wv = getBridge() != null ? getBridge().getWebView() : null;
                if (wv != null && wv.canGoBack()) {
                    wv.goBack();
                    return;
                }
                setEnabled(false);
                getOnBackPressedDispatcher().onBackPressed();
            }
        });
    }
}
