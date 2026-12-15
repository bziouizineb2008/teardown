import test from 'node:test'
import assert from 'node:assert/strict'
import {
  createInitialResources,
  getResourceTotals,
  runMountChurn,
  setResourceMode,
  toggleResource,
} from './lab-state.js'

test('switching one resource to fixed leaves the other resource modes unchanged', () => {
  const initial = createInitialResources()
  const changed = setResourceMode(initial, 'intervals', 'fixed')

  assert.equal(changed.intervals.mode, 'fixed')
  assert.equal(changed.listeners.mode, 'leaky')
  assert.equal(initial.intervals.mode, 'leaky')
})

test('fixed resources return to zero when unmounted', () => {
  const fixed = setResourceMode(createInitialResources(), 'intervals', 'fixed')
  const mounted = toggleResource(fixed, 'intervals')
  const unmounted = toggleResource(mounted, 'intervals')

  assert.equal(getResourceTotals(unmounted).intervals, 0)
  assert.equal(unmounted.intervals.retained, 0)
})

test('leaky resources retain their weight on unmount and through ten churn cycles', () => {
  const mounted = toggleResource(createInitialResources(), 'listeners')
  const unmounted = toggleResource(mounted, 'listeners')
  const churned = runMountChurn(unmounted)

  assert.equal(getResourceTotals(unmounted).listeners, 2)
  assert.equal(getResourceTotals(churned).listeners, 22)
  assert.equal(churned.listeners.mounted, false)
})

test('fixed resources stay clean during mount churn', () => {
  const resources = setResourceMode(createInitialResources(), 'trees', 'fixed')
  const churned = runMountChurn(resources)

  assert.equal(getResourceTotals(churned).trees, 0)
})
