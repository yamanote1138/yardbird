<template>
  <div class="p-2">
    <UButton
      v-if="route"
      block
      size="md"
      :color="buttonColor"
      :loading="activating"
      :disabled="!isConnected"
      @click="handleActivate"
    >
      <template #leading>
        <UIcon v-if="!activating" name="i-mdi-routes" />
      </template>
      <span class="truncate min-w-0 text-xs @[120px]:text-sm">{{ route.userName || route.name }}</span>
    </UButton>
    <p v-else class="text-neutral-500 text-sm">Route not found: {{ name }}</p>
  </div>
</template>

<script setup lang="ts">
import { ref, computed } from 'vue'
import { useJmri } from '@/plugins/jmri'
import { RouteState } from '@/types/jmri'

const props = defineProps<{ name: string }>()

const { jmriState, isConnected, activateRoute } = useJmri()

const activating = ref(false)

const route = computed(() => jmriState.value.routes.get(props.name))

// A route's turnouts are lined up while it is active; inconsistent means one has moved since
const buttonColor = computed(() => {
  switch (route.value?.state) {
    case RouteState.ACTIVE:   return 'primary'
    case RouteState.INACTIVE: return 'neutral'
    default:                  return 'warning'
  }
})

async function handleActivate() {
  activating.value = true
  try {
    await activateRoute(props.name)
  } catch {
    // logged in useJmri
  } finally {
    activating.value = false
  }
}
</script>
