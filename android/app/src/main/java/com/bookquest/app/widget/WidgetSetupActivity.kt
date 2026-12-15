package com.bookquest.app.widget

import android.app.Activity
import android.os.Bundle
import android.widget.Toast

/**
 * 웹 앱의 위젯 연결 창(src/components/WidgetConnectModal.tsx)이
 * intent://widget-setup?token=bq_… 로 여는 화면. 토큰을 저장하고 위젯을 새로 그린 뒤 바로 닫힌다.
 * 토큰은 노트 탭 → 🤖 Claude 연결의 목록에 "Android 위젯"으로 보이고, 거기서 지우면 위젯 연결이 끊긴다.
 */
class WidgetSetupActivity : Activity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val token = intent?.data?.getQueryParameter("token")
        if (token != null && WidgetPrefs.TOKEN_RE.matches(token)) {
            WidgetPrefs.setToken(this, token)
            WidgetUpdater.refreshInBackground(this)
            Toast.makeText(applicationContext, "위젯을 연결했어요", Toast.LENGTH_SHORT).show()
        } else {
            Toast.makeText(applicationContext, "연결 정보가 올바르지 않아요", Toast.LENGTH_SHORT).show()
        }
        // 이 화면은 바로 닫히므로 안내는 applicationContext로 띄운다 (Activity로 띄우면 닫힐 때 같이 사라진다)
        finish()
    }
}
