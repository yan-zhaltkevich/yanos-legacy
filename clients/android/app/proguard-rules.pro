-keep class app.yanos.client.** { *; }
# WorkManager's Room database is created by reflection (R8 full mode would drop the constructor).
-keep class * extends androidx.room.RoomDatabase { <init>(); }
-keep class androidx.work.impl.** { <init>(...); }
