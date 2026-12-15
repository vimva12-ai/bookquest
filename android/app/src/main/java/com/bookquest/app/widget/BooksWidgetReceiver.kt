package com.bookquest.app.widget

import androidx.glance.appwidget.GlanceAppWidget
import androidx.glance.appwidget.GlanceAppWidgetReceiver

/** 위젯 등록 지점. 정기 업데이트(30분)는 books_widget_info.xml의 updatePeriodMillis */
class BooksWidgetReceiver : GlanceAppWidgetReceiver() {
    override val glanceAppWidget: GlanceAppWidget = BooksWidget()
}
