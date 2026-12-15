package com.bookquest.app.widget

import android.content.Context
import com.bookquest.app.BuildConfig
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

/** 위젯 한 줄 = 읽는 중인 책 한 권 */
data class BookItem(val id: String, val title: String, val author: String, val read: Int, val total: Int) {
    val percent: Int get() = if (total > 0) ((read * 100f) / total).toInt().coerceIn(0, 100) else 0
}

/** 위젯이 그릴 상태 */
sealed interface WidgetData {
    /** 아직 연결 안 됨 (토큰 없음) */
    data object NotConnected : WidgetData

    /** 토큰이 지워졌거나 틀림 → 다시 연결해야 함 */
    data object Unauthorized : WidgetData

    /** 마지막으로 읽은 목록. error가 있으면 이번 새로고침은 실패했고 이 목록은 예전 것 */
    data class Loaded(val books: List<BookItem>, val loadedAt: Long, val error: Boolean = false) : WidgetData
}

/** 위젯 연결 토큰 (bq_…). 앱 전용 저장소에만 두고 백업하지 않는다(allowBackup=false) */
object WidgetPrefs {
    private const val FILE = "widget"
    private const val KEY_TOKEN = "token"
    val TOKEN_RE = Regex("^bq_[A-Za-z0-9_-]{40,64}$")

    fun token(context: Context): String? =
        context.getSharedPreferences(FILE, Context.MODE_PRIVATE).getString(KEY_TOKEN, null)

    fun setToken(context: Context, token: String?) {
        context.getSharedPreferences(FILE, Context.MODE_PRIVATE).edit().apply {
            if (token == null) remove(KEY_TOKEN) else putString(KEY_TOKEN, token)
        }.apply()
    }
}

/**
 * 책 목록을 웹 앱의 /api/mcp (Claude 커넥터와 같은 곳)에서 list_books 도구로 읽는다.
 * DB를 따로 만들지 않고 이미 있는 토큰 인증·RPC를 그대로 쓴다.
 */
object BookRepository {
    private class UnauthorizedException : Exception()

    suspend fun load(context: Context, previous: WidgetData?): WidgetData {
        val token = WidgetPrefs.token(context) ?: return WidgetData.NotConnected
        return try {
            WidgetData.Loaded(fetchReadingBooks(token), System.currentTimeMillis())
        } catch (e: UnauthorizedException) {
            WidgetPrefs.setToken(context, null)
            WidgetData.Unauthorized
        } catch (e: Exception) {
            // 네트워크 오류: 예전 목록이 있으면 그대로 보여 주고 표시만 한다
            (previous as? WidgetData.Loaded)?.copy(error = true)
                ?: WidgetData.Loaded(emptyList(), System.currentTimeMillis(), error = true)
        }
    }

    private suspend fun fetchReadingBooks(token: String): List<BookItem> = withContext(Dispatchers.IO) {
        val body = JSONObject()
            .put("jsonrpc", "2.0")
            .put("id", 1)
            .put("method", "tools/call")
            .put("params", JSONObject().put("name", "list_books").put("arguments", JSONObject()))
            .toString()
        val conn = (URL("${BuildConfig.SITE_URL}/api/mcp").openConnection() as HttpURLConnection).apply {
            requestMethod = "POST"
            connectTimeout = 10_000
            readTimeout = 15_000
            doOutput = true
            setRequestProperty("Authorization", "Bearer $token")
            setRequestProperty("Content-Type", "application/json")
            setRequestProperty("Accept", "application/json, text/event-stream")
        }
        try {
            conn.outputStream.use { it.write(body.toByteArray()) }
            if (conn.responseCode == 401) throw UnauthorizedException()
            if (conn.responseCode !in 200..299) error("HTTP ${conn.responseCode}")
            val response = JSONObject(conn.inputStream.bufferedReader().use { it.readText() })
            val result = response.getJSONObject("result")
            if (result.optBoolean("isError")) error("tool error")
            val text = result.getJSONArray("content").getJSONObject(0).getString("text")
            parseBooks(JSONObject(text).getJSONArray("books"))
        } finally {
            conn.disconnect()
        }
    }

    /** 읽는 중인 책만, 완독에 가까운 순 */
    private fun parseBooks(array: JSONArray): List<BookItem> = buildList {
        for (i in 0 until array.length()) {
            val b = array.getJSONObject(i)
            if (b.optString("status") != "reading") continue
            add(
                BookItem(
                    id = b.optString("id"),
                    title = b.optString("title"),
                    author = b.optString("author"),
                    read = b.optInt("read_pages"),
                    total = b.optInt("total_pages"),
                ),
            )
        }
    }.sortedWith(compareByDescending<BookItem> { it.percent }.thenBy { it.title })
}

/** 위젯 상태(Preferences)에 넣어 둘 JSON */
object WidgetJson {
    fun encode(data: WidgetData): String = when (data) {
        WidgetData.NotConnected -> JSONObject().put("kind", "not_connected")
        WidgetData.Unauthorized -> JSONObject().put("kind", "unauthorized")
        is WidgetData.Loaded -> JSONObject()
            .put("kind", "loaded")
            .put("loadedAt", data.loadedAt)
            .put("error", data.error)
            .put("books", JSONArray().apply {
                data.books.forEach {
                    put(
                        JSONObject().put("id", it.id).put("title", it.title).put("author", it.author)
                            .put("read", it.read).put("total", it.total),
                    )
                }
            })
    }.toString()

    fun decode(raw: String?): WidgetData? {
        if (raw.isNullOrEmpty()) return null
        return runCatching {
            val o = JSONObject(raw)
            when (o.getString("kind")) {
                "not_connected" -> WidgetData.NotConnected
                "unauthorized" -> WidgetData.Unauthorized
                else -> {
                    val arr = o.getJSONArray("books")
                    WidgetData.Loaded(
                        books = List(arr.length()) { i ->
                            val b = arr.getJSONObject(i)
                            BookItem(b.getString("id"), b.getString("title"), b.optString("author"), b.getInt("read"), b.getInt("total"))
                        },
                        loadedAt = o.getLong("loadedAt"),
                        error = o.optBoolean("error"),
                    )
                }
            }
        }.getOrNull()
    }
}
