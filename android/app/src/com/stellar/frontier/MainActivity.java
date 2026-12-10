package com.stellar.frontier;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;

/**
 * Обёртка игры: WebView + офлайн-копия game.html в filesDir.
 * Показывает статус загрузки и понятную ошибку вместо чёрного экрана.
 */
public class MainActivity extends Activity {

    private static final String UPDATE_URL = "https://r1aven15.github.io/stellar-frontier/game.html";
    private static final String ASSET = "game.html";

    private WebView web;
    private File gameFile;
    private FrameLayout root;
    private LinearLayout statusBox;
    private TextView statusText;
    private boolean pageReady = false;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        gameFile = new File(getFilesDir(), ASSET);
        String startupError = null;
        // Копия в filesDir живёт между запусками, поэтому после установки новой
        // версии APK её надо перезаписать: иначе приложение навсегда играет
        // старый game.html, а сайт показывает новый.
        if (needsAssetRefresh(gameFile)) {
            startupError = copyAsset(ASSET, gameFile);
            if (startupError == null) gameFile.setLastModified(System.currentTimeMillis());
        }
        // Трек лежит рядом с game.html: music.js грузит его относительным путём.
        File musicDir = new File(getFilesDir(), "music");
        if (!musicDir.isDirectory()) musicDir.mkdirs();
        File musicFile = new File(musicDir, "ambient.mp3");
        if (needsAssetRefresh(musicFile)) {
            copyAsset("music/ambient.mp3", musicFile);
            musicFile.setLastModified(System.currentTimeMillis());
        }

        root = new FrameLayout(this);
        root.setBackgroundColor(0xFF05080F);

        web = new WebView(this);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setDatabaseEnabled(true);
        s.setAllowFileAccess(true);
        s.setAllowContentAccess(true);
        // Трек лежит в подкаталоге music/ рядом с game.html: без этого флага
        // WebView может не отдать файл медиаэлементу страницы с file://.
        s.setAllowFileAccessFromFileURLs(true);
        s.setAllowUniversalAccessFromFileURLs(true);
        s.setLoadWithOverviewMode(true);
        s.setUseWideViewPort(true);
        s.setSupportZoom(false);
        s.setBuiltInZoomControls(false);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setCacheMode(WebSettings.LOAD_DEFAULT);
        try {
            s.setAllowFileAccessFromFileURLs(true);
            s.setAllowUniversalAccessFromFileURLs(true);
        } catch (Throwable ignored) { }

        web.setBackgroundColor(0xFF05080F);
        web.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageFinished(WebView view, String url) {
                pageReady = true;
                hideStatus();
            }

            @Override
            public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request != null && request.isForMainFrame()) {
                    showStatus("Не удалось загрузить игру\n" + error.getDescription()
                            + "\n\nНажмите «Повторить» или переустановите APK.");
                }
            }
        });
        web.setWebChromeClient(new WebChromeClient());
        web.addJavascriptInterface(new Bridge(), "SFAndroid");

        root.addView(web, new FrameLayout.LayoutParams(-1, -1));
        buildStatusOverlay();
        setContentView(root);
        hideSystemUi();

        if (startupError != null) {
            showStatus("Ошибка распаковки игры:\n" + startupError + "\n\nПереустановите APK.");
            return;
        }

        showStatus("Загрузка Stellar Frontier…");
        web.loadUrl("file://" + gameFile.getAbsolutePath());

        new Handler(Looper.getMainLooper()).postDelayed(new Runnable() {
            @Override public void run() {
                if (!pageReady) {
                    showStatus("Игра загружается дольше обычного…\n"
                            + "Если так и висит — закройте приложение и откройте снова.\n"
                            + "Файл игры: " + gameFile.length() / 1024 + " КБ");
                }
            }
        }, 15000);
    }

    /** Файл игры устарел, если его нет, он битый или старше установки APK. */
    private boolean needsAssetRefresh(File f) {
        if (!f.exists() || f.length() < 1000) return true;
        long installedAt = 0;
        try {
            installedAt = getPackageManager().getPackageInfo(getPackageName(), 0).lastUpdateTime;
        } catch (Exception ignored) { }
        return f.lastModified() < installedAt;
    }

    private String appVersion() {
        try {
            return getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
        } catch (Exception e) {
            return "?";
        }
    }

    private void buildStatusOverlay() {
        statusBox = new LinearLayout(this);
        statusBox.setOrientation(LinearLayout.VERTICAL);
        statusBox.setGravity(Gravity.CENTER);
        statusBox.setBackgroundColor(0xFF05080F);
        statusBox.setPadding(48, 48, 48, 48);

        statusText = new TextView(this);
        statusText.setTextColor(0xFF9FD8FF);
        statusText.setTextSize(16);
        statusText.setGravity(Gravity.CENTER);
        statusBox.addView(statusText);

        Button retry = new Button(this);
        retry.setText("Повторить");
        retry.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) {
                pageReady = false;
                showStatus("Загрузка Stellar Frontier…");
                web.reload();
            }
        });
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(-2, -2);
        lp.topMargin = 32;
        statusBox.addView(retry, lp);
        statusBox.setVisibility(View.GONE);

        root.addView(statusBox, new FrameLayout.LayoutParams(-1, -1));
    }

    private void showStatus(final String text) {
        runOnUiThread(new Runnable() {
            @Override public void run() {
                if (statusText != null) statusText.setText(text);
                if (statusBox != null) statusBox.setVisibility(View.VISIBLE);
            }
        });
    }

    private void hideStatus() {
        runOnUiThread(new Runnable() {
            @Override public void run() {
                if (statusBox != null) statusBox.setVisibility(View.GONE);
            }
        });
    }

    private void hideSystemUi() {
        View d = getWindow().getDecorView();
        d.setSystemUiVisibility(
                View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                        | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                        | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                        | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                        | View.SYSTEM_UI_FLAG_FULLSCREEN
                        | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY);
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) hideSystemUi();
    }

    /** @return null при успехе, иначе текст ошибки */
    private String copyAsset(String name, File dst) {
        try (InputStream in = getAssets().open(name); FileOutputStream out = new FileOutputStream(dst)) {
            byte[] buf = new byte[16384];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            return null;
        } catch (IOException e) {
            return String.valueOf(e.getMessage());
        }
    }

    private void toast(final String text) {
        runOnUiThread(new Runnable() {
            @Override public void run() { Toast.makeText(MainActivity.this, text, Toast.LENGTH_LONG).show(); }
        });
    }

    /** Мост в JavaScript: window.SFAndroid */
    private class Bridge {
        @JavascriptInterface
        public String version() {
            return appVersion();
        }

        @JavascriptInterface
        public void checkUpdate() {
            new Thread(new Runnable() {
                @Override public void run() { downloadUpdate(); }
            }).start();
        }

        @JavascriptInterface
        public void toastMsg(String text) {
            toast(text);
        }
    }

    private void downloadUpdate() {
        File tmp = new File(getFilesDir(), "game_new.html");
        HttpURLConnection c = null;
        try {
            URL url = new URL(UPDATE_URL + "?t=" + System.currentTimeMillis());
            c = (HttpURLConnection) url.openConnection();
            c.setConnectTimeout(15000);
            c.setReadTimeout(30000);
            c.setRequestProperty("Cache-Control", "no-cache");
            c.setInstanceFollowRedirects(true);
            if (c.getResponseCode() != 200) throw new IOException("HTTP " + c.getResponseCode());

            long total = 0;
            try (InputStream in = c.getInputStream(); FileOutputStream out = new FileOutputStream(tmp)) {
                byte[] buf = new byte[16384];
                int n;
                while ((n = in.read(buf)) > 0) { out.write(buf, 0, n); total += n; }
            }
            if (total < 10000) throw new IOException("файл слишком мал");

            if (sameContent(tmp, gameFile)) {
                tmp.delete();
                toast("У вас последняя версия ✓");
                return;
            }
            if (gameFile.exists() && !gameFile.delete()) throw new IOException("не удалось заменить файл");
            if (!tmp.renameTo(gameFile)) throw new IOException("не удалось сохранить обновление");
            gameFile.setLastModified(System.currentTimeMillis());
            toast("Обновление установлено! Перезапуск…");
            runOnUiThread(new Runnable() {
                @Override public void run() {
                    pageReady = false;
                    showStatus("Обновление установлено, перезапуск…");
                    web.reload();
                }
            });
        } catch (Exception e) {
            if (tmp.exists()) tmp.delete();
            toast("Обновление не удалось: " + e.getMessage());
        } finally {
            if (c != null) c.disconnect();
        }
    }

    private boolean sameContent(File a, File b) {
        if (!b.exists() || a.length() != b.length()) return false;
        try (FileInputStream ia = new FileInputStream(a); FileInputStream ib = new FileInputStream(b)) {
            byte[] ba = new byte[8192], bb = new byte[8192];
            int na, nb;
            while (true) {
                na = ia.read(ba);
                nb = ib.read(bb);
                if (na != nb) return false;
                if (na <= 0) return true;
                for (int i = 0; i < na; i++) if (ba[i] != bb[i]) return false;
            }
        } catch (IOException e) {
            return false;
        }
    }

    @Override
    public void onBackPressed() {
        if (web != null && web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }
}
