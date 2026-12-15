package com.bookquest.app.widget

import android.content.Context
import android.content.Intent
import android.net.Uri
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.datastore.preferences.core.Preferences
import androidx.datastore.preferences.core.longPreferencesKey
import androidx.datastore.preferences.core.stringPreferencesKey
import androidx.glance.GlanceId
import androidx.glance.GlanceModifier
import androidx.glance.Image
import androidx.glance.ImageProvider
import androidx.glance.action.ActionParameters
import androidx.glance.action.clickable
import androidx.glance.appwidget.GlanceAppWidget
import androidx.glance.appwidget.GlanceAppWidgetManager
import androidx.glance.appwidget.LinearProgressIndicator
import androidx.glance.appwidget.action.ActionCallback
import androidx.glance.appwidget.action.actionRunCallback
import androidx.glance.appwidget.action.actionStartActivity
import androidx.glance.appwidget.appWidgetBackground
import androidx.glance.appwidget.cornerRadius
import androidx.glance.appwidget.lazy.LazyColumn
import androidx.glance.appwidget.lazy.items
import androidx.glance.appwidget.provideContent
import androidx.glance.appwidget.state.getAppWidgetState
import androidx.glance.appwidget.state.updateAppWidgetState
import androidx.glance.background
import androidx.glance.color.ColorProvider
import androidx.glance.currentState
import androidx.glance.layout.Alignment
import androidx.glance.layout.Box
import androidx.glance.layout.Column
import androidx.glance.layout.Row
import androidx.glance.layout.Spacer
import androidx.glance.layout.fillMaxSize
import androidx.glance.layout.fillMaxWidth
import androidx.glance.layout.height
import androidx.glance.layout.padding
import androidx.glance.layout.size
import androidx.glance.layout.width
import androidx.glance.state.GlanceStateDefinition
import androidx.glance.state.PreferencesGlanceStateDefinition
import androidx.glance.text.FontWeight
import androidx.glance.text.Text
import androidx.glance.text.TextAlign
import androidx.glance.text.TextStyle
import com.bookquest.app.BuildConfig
import com.bookquest.app.R
import com.google.androidbrowserhelper.trusted.LauncherActivity
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale

/**
 * "읽는 중인 책" 홈 화면 위젯. 읽기 전용이다 — 페이지 기록은 EXP·골드 계산이 있는 앱에서 한다.
 *
 * 데이터는 위젯 상태(Preferences)에 JSON으로 넣어 두고 화면은 그 상태만 읽는다.
 * Glance는 화면이 떠 있는 동안 provideGlance를 다시 부르지 않으므로, 새로 읽은 데이터는 상태로 넘겨야 화면이 바뀐다.
 */
class BooksWidget : GlanceAppWidget() {

    override val stateDefinition: GlanceStateDefinition<*> = PreferencesGlanceStateDefinition

    override suspend fun provideGlance(context: Context, id: GlanceId) {
        val prefs = getAppWidgetState(context, PreferencesGlanceStateDefinition, id)
        // 방금(10초 안에) 새로 읽어 넣은 상태가 있으면 다시 읽지 않는다
        if (System.currentTimeMillis() - (prefs[LOADED_AT] ?: 0L) > 10_000) {
            WidgetUpdater.store(context, id, BookRepository.load(context, WidgetJson.decode(prefs[DATA])))
        }
        provideContent {
            WidgetContent(WidgetJson.decode(currentState<Preferences>()[DATA]) ?: WidgetData.NotConnected)
        }
    }

    companion object {
        val DATA = stringPreferencesKey("data")
        val LOADED_AT = longPreferencesKey("loadedAt")
    }
}

/** 모든 위젯을 새 데이터로 바꾼다. 연결 직후·↻ 버튼에서 부른다 */
object WidgetUpdater {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.Default)

    suspend fun refresh(context: Context) {
        val manager = GlanceAppWidgetManager(context)
        val ids = manager.getGlanceIds(BooksWidget::class.java)
        if (ids.isEmpty()) return
        val previous = WidgetJson.decode(getAppWidgetState(context, PreferencesGlanceStateDefinition, ids.first())[BooksWidget.DATA])
        val data = BookRepository.load(context, previous)
        ids.forEach { store(context, it, data) }
        ids.forEach { BooksWidget().update(context, it) }
    }

    fun refreshInBackground(context: Context) {
        val app = context.applicationContext
        scope.launch { refresh(app) }
    }

    suspend fun store(context: Context, id: GlanceId, data: WidgetData) {
        updateAppWidgetState(context, id) {
            it[BooksWidget.DATA] = WidgetJson.encode(data)
            it[BooksWidget.LOADED_AT] = System.currentTimeMillis()
        }
    }
}

class RefreshAction : ActionCallback {
    override suspend fun onAction(context: Context, glanceId: GlanceId, parameters: ActionParameters) {
        WidgetUpdater.refresh(context)
    }
}

// ---------- 화면 ----------

// 앱 팔레트 (웹 globals.css와 같은 값). 낮/밤은 휴대폰 다크 모드를 따른다
private val Bg = ColorProvider(day = Color(0xFFF5F2ED), night = Color(0xFF1A1F1A))
private val TextMain = ColorProvider(day = Color(0xFF2D3A2E), night = Color(0xFFE8EDE8))
private val TextSub = ColorProvider(day = Color(0xFF6B7C6B), night = Color(0xFF8E9C8E))
private val Accent = ColorProvider(day = Color(0xFF3D5A3E), night = Color(0xFF6BA368))
private val Bar = ColorProvider(day = Color(0xFF5B8C5A), night = Color(0xFF6BA368))
private val Track = ColorProvider(day = Color(0xFFE8E4DD), night = Color(0xFF2A342A))
private val Warn = ColorProvider(day = Color(0xFFB85C4A), night = Color(0xFFE08A78))

/** 앱을 주소와 함께 연다 (TWA LauncherActivity는 intent의 주소가 있으면 그 주소로 연다) */
private fun openApp(context: Context, path: String = "/") = actionStartActivity(
    Intent(context, LauncherActivity::class.java)
        .setAction(Intent.ACTION_VIEW)
        .setData(Uri.parse("${BuildConfig.SITE_URL}$path")),
)

@Composable
private fun WidgetContent(data: WidgetData) {
    val context = androidx.glance.LocalContext.current
    Column(
        modifier = GlanceModifier
            .fillMaxSize()
            .appWidgetBackground()
            .cornerRadius(16.dp)
            .background(Bg)
            .padding(horizontal = 12.dp, vertical = 10.dp),
    ) {
        Header(data)
        Spacer(GlanceModifier.height(6.dp))
        when (data) {
            WidgetData.NotConnected, WidgetData.Unauthorized -> Message(
                title = if (data == WidgetData.Unauthorized) "연결이 끊겼어요" else "계정 연결이 필요해요",
                body = "눌러서 앱에서 \"연결하기\"를 눌러 주세요",
                modifier = GlanceModifier.clickable(openApp(context, "/?widget-connect=1")),
            )
            is WidgetData.Loaded -> if (data.books.isEmpty()) {
                Message(
                    title = if (data.error) "불러오지 못했어요" else "읽는 중인 책이 없어요",
                    body = if (data.error) "↻ 를 눌러 다시 시도해 주세요" else "서재에서 책을 \"읽는 중\"으로 바꿔 보세요",
                    modifier = GlanceModifier.clickable(openApp(context)),
                )
            } else {
                LazyColumn(modifier = GlanceModifier.fillMaxSize()) {
                    items(data.books, itemId = { it.id.hashCode().toLong() }) { book ->
                        BookRow(book, GlanceModifier.clickable(openApp(context)))
                    }
                }
            }
        }
    }
}

@Composable
private fun Header(data: WidgetData) {
    val context = androidx.glance.LocalContext.current
    Row(modifier = GlanceModifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
        Row(
            modifier = GlanceModifier.defaultWeight().clickable(openApp(context)),
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Image(provider = ImageProvider(R.drawable.widget_icon), contentDescription = null, modifier = GlanceModifier.size(20.dp))
            Spacer(GlanceModifier.width(6.dp))
            val title = when (data) {
                is WidgetData.Loaded -> "읽는 중 ${data.books.size}권"
                else -> "Book Quest"
            }
            Text(title, style = TextStyle(color = TextMain, fontSize = 14.sp, fontWeight = FontWeight.Bold), maxLines = 1)
            if (data is WidgetData.Loaded) {
                Spacer(GlanceModifier.width(6.dp))
                Text(
                    if (data.error) "⚠ 새로고침 실패" else SimpleDateFormat("HH:mm", Locale.KOREA).format(Date(data.loadedAt)),
                    style = TextStyle(color = if (data.error) Warn else TextSub, fontSize = 11.sp),
                    maxLines = 1,
                )
            }
        }
        Text(
            "↻",
            modifier = GlanceModifier.padding(horizontal = 6.dp).clickable(actionRunCallback<RefreshAction>()),
            style = TextStyle(color = Accent, fontSize = 18.sp, fontWeight = FontWeight.Bold),
        )
    }
}

@Composable
private fun BookRow(book: BookItem, modifier: GlanceModifier) {
    Column(modifier = modifier.fillMaxWidth().padding(vertical = 5.dp)) {
        Row(modifier = GlanceModifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
            Text(
                book.title,
                modifier = GlanceModifier.defaultWeight(),
                style = TextStyle(color = TextMain, fontSize = 13.sp, fontWeight = FontWeight.Medium),
                maxLines = 1,
            )
            Spacer(GlanceModifier.width(6.dp))
            Text("${book.percent}%", style = TextStyle(color = Accent, fontSize = 12.sp, fontWeight = FontWeight.Bold), maxLines = 1)
        }
        Spacer(GlanceModifier.height(3.dp))
        LinearProgressIndicator(
            progress = book.percent / 100f,
            modifier = GlanceModifier.fillMaxWidth().height(5.dp),
            color = Bar,
            backgroundColor = Track,
        )
        Spacer(GlanceModifier.height(2.dp))
        Text(
            "${book.read} / ${book.total}p" + if (book.author.isNotBlank()) " · ${book.author}" else "",
            style = TextStyle(color = TextSub, fontSize = 11.sp),
            maxLines = 1,
        )
    }
}

@Composable
private fun Message(title: String, body: String, modifier: GlanceModifier) {
    Box(modifier = modifier.fillMaxSize(), contentAlignment = Alignment.Center) {
        Column(horizontalAlignment = Alignment.CenterHorizontally) {
            Text(title, style = TextStyle(color = TextMain, fontSize = 13.sp, fontWeight = FontWeight.Bold, textAlign = TextAlign.Center))
            Spacer(GlanceModifier.height(4.dp))
            Text(body, style = TextStyle(color = TextSub, fontSize = 11.sp, textAlign = TextAlign.Center))
        }
    }
}
