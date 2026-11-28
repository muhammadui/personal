import { Platform, ScrollView, StyleSheet, Text, View } from "react-native"
import { SafeAreaView } from "react-native-safe-area-context"
import { useEffect, useState } from "react"
import { runSpike, type SpikeReport } from "../spike/run-spike"
import { useTheme } from "../theme/use-theme"

/** Developer screen for the N-A1 storage spike. Open with personal://storage-test. Runs once on open. */
export default function StorageTest() {
  const t = useTheme()
  const [report, setReport] = useState<SpikeReport | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let alive = true
    runSpike()
      .then((r) => {
        console.log(`[spike] RESULT ${Platform.OS} ${JSON.stringify(r)}`)
        // Short lines too: the iOS system log cuts long messages.
        for (const x of r.timings) console.log(`[spike-timing] ${Platform.OS} ${x.ms} ms ${x.name}`)
        if (alive) setReport(r)
      })
      .catch((e: unknown) => {
        const message = e instanceof Error ? `${e.name}: ${e.message}\n${e.stack ?? ""}` : String(e)
        console.error(`[spike] FAILED ${Platform.OS} ${message}`)
        if (alive) setError(message)
      })
    return () => {
      alive = false
    }
  }, [])

  const rows = report ? [report.persistence, ...report.checks] : []

  return (
    <SafeAreaView style={[styles.fill, { backgroundColor: t.color.canvas }]}>
      <ScrollView contentContainerStyle={{ padding: t.spacing.s5, gap: t.spacing.s3 }}>
        <Text style={[t.type.title2, { color: t.color.ink }]}>Storage test</Text>
        {!report && !error && <Text style={[t.type.body, { color: t.color.inkMuted }]}>Running…</Text>}
        {error && <Text style={[t.type.code, { color: t.color.danger }]}>{error}</Text>}
        {report && <Text style={[t.type.meta, { color: t.color.inkMuted }]}>{report.engine}</Text>}
        {rows.map((c) => (
          <View key={c.name} style={{ gap: t.spacing.s1 }}>
            <Text style={[t.type.bodyStrong, { color: c.ok ? t.color.success : t.color.danger }]}>
              {c.ok ? "Pass" : "Fail"}: {c.name}
            </Text>
            <Text style={[t.type.meta, { color: t.color.inkSecondary }]}>{c.detail}</Text>
          </View>
        ))}
        {report?.timings.map((x) => (
          <Text key={x.name} style={[t.type.code, { color: t.color.ink }]}>
            {x.ms} ms{x.perSecond ? ` (${x.perSecond}/s)` : ""} {x.name}
          </Text>
        ))}
      </ScrollView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({ fill: { flex: 1 } })
