package fun.wudaoyi.blog;

import android.os.Bundle;
import android.view.View;
import androidx.activity.EdgeToEdge;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);

        // Capacitor 9 默认把系统栏 insets 透传给页面，但博客页面只处理了底部安全区；
        // 这里把状态栏/刘海高度作为 WebView 的 padding，保证页头和底部内容不被系统栏遮挡。
        // 旧版 WebView（< 140）时 Capacitor 已在 DecorView 上处理过，此处拿到的 insets 为 0，不会重复。
        View webView = getBridge().getWebView();
        ViewCompat.setOnApplyWindowInsetsListener(webView, (view, insets) -> {
            Insets bars = insets.getInsets(
                WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout()
            );
            // 底部交给页面已有的 env(safe-area-inset-bottom)，避免和手势条留白叠加
            view.setPadding(bars.left, bars.top, bars.right, 0);
            return insets;
        });
        ViewCompat.requestApplyInsets(webView);
    }
}
