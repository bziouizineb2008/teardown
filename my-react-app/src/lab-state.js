export const resourceTypes = [
  {
    id: 'intervals',
    title: 'Orphaned interval',
    icon: '◷',
    description: 'A one-second clock that outlives the card it was started in.',
    unit: 'intervals still alive',
    weight: 1,
    leakCopy: 'The clock keeps ticking after this card is gone.',
    fixedCopy: 'The interval is cleared as soon as the card unmounts.',
  },
  {
    id: 'listeners',
    title: 'Stacked listeners',
    icon: '◉',
    description: 'Resize and scroll handlers added on every mount, never removed.',
    unit: 'listener pairs attached',
    weight: 2,
    leakCopy: 'Old handlers keep responding to every resize and scroll.',
    fixedCopy: 'Both listeners are removed with the same function reference.',
  },
  {
    id: 'subscriptions',
    title: 'Live subscription',
    icon: '♧',
    description: 'Socket-style feed. Unmount without unsubscribing and it keeps writing.',
    unit: 'live subscriptions',
    weight: 1,
    leakCopy: 'The feed stays subscribed and keeps sending updates.',
    fixedCopy: 'The subscription is closed when the card unmounts.',
  },
  {
    id: 'trees',
    title: 'Detached DOM tree',
    icon: '⌘',
    description: 'Rows built with createElement and cached in module scope forever.',
    unit: 'trees retained',
    weight: 40,
    leakCopy: 'Detached rows stay reachable from a module-level cache.',
    fixedCopy: 'The cache is cleared so detached nodes can be collected.',
  },
]

const resourceById = Object.fromEntries(resourceTypes.map((resource) => [resource.id, resource]))

export function createInitialResources() {
  return Object.fromEntries(resourceTypes.map(({ id }) => [
    id,
    { mode: 'leaky', mounted: false, retained: 0 },
  ]))
}

export function toggleResource(resources, id) {
  const resource = resourceById[id]
  const state = resources[id]

  return {
    ...resources,
    [id]: state.mounted
      ? {
          ...state,
          mounted: false,
          retained: state.mode === 'leaky' ? state.retained + resource.weight : state.retained,
        }
      : { ...state, mounted: true },
  }
}

export function setResourceMode(resources, id, mode) {
  const state = resources[id]
  if (state.mode === mode) return resources

  return {
    ...resources,
    [id]: {
      mode,
      mounted: false,
      retained: mode === 'fixed' ? 0 : state.retained,
    },
  }
}

export function runMountChurn(resources) {
  return Object.fromEntries(resourceTypes.map(({ id, weight }) => {
    const state = resources[id]
    return [
      id,
      {
        ...state,
        mounted: false,
        retained: state.mode === 'leaky'
          ? state.retained + weight * (10 + Number(state.mounted))
          : 0,
      },
    ]
  }))
}

export function getResourceTotals(resources) {
  return Object.fromEntries(resourceTypes.map(({ id, weight }) => [
    id,
    resources[id].retained + (resources[id].mounted ? weight : 0),
  ]))
}
