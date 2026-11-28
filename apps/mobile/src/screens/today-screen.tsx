import { addTask, getTimeZone, inboxId, startOfLocalDay, todayTasks, type Stored } from "@personal/client"
import { useEffect, useState } from "react"
import { Alert, FlatList, KeyboardAvoidingView, Platform, Text, View } from "react-native"
import { SafeAreaView } from "react-native-safe-area-context"
import { useLiveQuery } from "../data/use-live-query"
import { useSession, useSessionContext, useSyncStatus } from "../session/session-provider"
import { syncBanner, syncLabel } from "../sync/sync-label"
import { useTheme } from "../theme/use-theme"
import { Banner } from "../ui/banner"
import { Button } from "../ui/button"
import { TextField } from "../ui/text-field"
import { TextLink } from "../ui/text-link"

type Props = { onVerify: () => void; onSignInAgain: () => void }

/**
 * Placeholder Today screen (N-B2): today's and overdue tasks from the shared queries, kept live,
 * plus a box to add a task due today. Proves the phone reads and writes the same local store and
 * syncs it through the shared engine. The designed screens come in N-B3.
 */
export function TodayScreen({ onVerify, onSignInAgain }: Props) {
  const t = useTheme()
  const { store, user } = useSession()
  const { signOut } = useSessionContext()
  const status = useSyncStatus()
  const [title, setTitle] = useState("")
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000)
    return () => clearInterval(timer)
  }, [])

  const day = Math.floor(now / 60_000)
  const timeZone = useLiveQuery(() => getTimeZone(store.db), [store], "Africa/Lagos")
  const tasks = useLiveQuery(
    async () => {
      const { overdue, today } = await todayTasks(store.db, new Date(), timeZone)
      return [...overdue, ...today]
    },
    [store, timeZone, day],
    [] as Stored<"tasks">[],
  )

  const add = async () => {
    const text = title.trim()
    if (!text) return
    setTitle("")
    const dueAt = startOfLocalDay(new Date(), timeZone).toISOString()
    await addTask(store, { title: text, listId: await inboxId(store.db), dueAt, dueHasTime: false })
  }

  const confirmSignOut = () => {
    const waiting = status.pending
    Alert.alert(
      "Sign out?",
      waiting > 0
        ? `${waiting} ${waiting === 1 ? "change hasn't" : "changes haven't"} synced yet and will be lost. Your notes and tasks are removed from this phone.`
        : "Your notes and tasks are removed from this phone. They stay in your account.",
      [
        { text: "Cancel", style: "cancel" },
        { text: "Sign out", style: "destructive", onPress: () => void signOut() },
      ],
    )
  }

  const banner = syncBanner(status)

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: t.color.canvas }}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <View style={{ paddingHorizontal: t.spacing.s5, paddingTop: t.spacing.s4, gap: t.spacing.s3 }}>
          <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
            <Text testID="sync-label" style={[t.type.meta, { color: status.online && !status.needsSignIn ? t.color.inkMuted : t.color.warnInk }]}>
              {syncLabel(status, now)}
            </Text>
            <TextLink label="Sign out" onPress={confirmSignOut} />
          </View>
          <Text accessibilityRole="header" style={[t.type.title1, { color: t.color.ink }]}>
            Today
          </Text>
          {banner ? (
            <Banner tone="warn" action={status.needsSignIn ? <Button label="Sign in" variant="secondary" onPress={onSignInAgain} /> : undefined}>
              {`${banner.title}. ${banner.body}`}
            </Banner>
          ) : null}
          {!user.emailVerified ? (
            <Banner tone="info" action={<Button label="Confirm" variant="secondary" onPress={onVerify} />}>
              Confirm your email to keep syncing.
            </Banner>
          ) : null}
        </View>
        <FlatList
          testID="today-list"
          data={tasks}
          keyExtractor={(task) => task.id}
          contentContainerStyle={{ padding: t.spacing.s5, gap: t.spacing.s2 }}
          ListEmptyComponent={<Text style={[t.type.body, { color: t.color.inkMuted }]}>Nothing due today.</Text>}
          renderItem={({ item }) => (
            <View
              style={{
                minHeight: 56,
                justifyContent: "center",
                paddingHorizontal: t.spacing.s4,
                borderRadius: t.radius.lg,
                borderWidth: 1,
                borderColor: t.color.line,
                backgroundColor: t.color.surface,
              }}
            >
              <Text style={[t.type.body, { color: t.color.ink }]}>{item.title}</Text>
            </View>
          )}
        />
        <View style={{ flexDirection: "row", gap: t.spacing.s2, padding: t.spacing.s4, borderTopWidth: 1, borderColor: t.color.line, backgroundColor: t.color.surface }}>
          <TextField
            testID="add-task-input"
            value={title}
            onChangeText={setTitle}
            placeholder="Add a task for today"
            accessibilityLabel="New task"
            returnKeyType="done"
            onSubmitEditing={() => void add()}
            style={{ flex: 1 }}
          />
          <Button testID="add-task-button" label="Add" size="lg" disabled={!title.trim()} onPress={() => void add()} />
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  )
}
