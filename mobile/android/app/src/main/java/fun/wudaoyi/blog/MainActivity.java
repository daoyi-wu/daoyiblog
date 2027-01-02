package fun.wudaoyi.blog;

import android.os.Bundle;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        // 安全区完全交给 Capacitor 9 的 SystemBars 插件处理：
        // 新版 WebView 把系统栏 insets 透传给页面，页面用 CSS env(safe-area-inset-*) 留白；
        // 旧版 WebView 由 Capacitor 在原生侧补 padding。这里不再自己给 WebView 加 padding，避免两套逻辑打架。

        // 系统返回键：先把网页自己的历史（二级 / 三级页、列表、首页）逐层退掉，退无可退才退出 App。
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                WebView webView = getBridge() != null ? getBridge().getWebView() : null;
                if (webView != null && webView.canGoBack()) {
                    webView.goBack();
                    return;
                }
                setEnabled(false);
                getOnBackPressedDispatcher().onBackPressed();
            }
        });
    }
}
