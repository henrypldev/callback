import { Stack, useRouter } from 'expo-router'
import { KeyboardAvoidingView, Platform } from 'react-native'

import { ApplicationForm } from '~/features/ApplicationForm'
import { useApi } from '~/lib/connection'
import { Group, Screen } from '~/ui/layout'
import { Text } from '~/ui/text'

export default function NewApplication() {
  const api = useApi()
  const router = useRouter()
  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={{ flex: 1 }}>
      <Stack.Screen options={{ title: 'New application' }} />
      <Screen testID="new-application-screen" gap={20}>
        <Text variant="lead" tone="secondary">
          The basics now. Interviews and emails attach as they happen.
        </Text>
        <Group>
          <ApplicationForm
            submitLabel="Add application"
            onCancel={() => router.back()}
            onSave={async (values) => {
              const { id } = await api((c) => c.applications.create({ payload: values }))
              router.replace({ pathname: '/applications/[id]', params: { id } })
            }}
          />
        </Group>
      </Screen>
    </KeyboardAvoidingView>
  )
}
