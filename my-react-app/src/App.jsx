import { useMemo, useState } from 'react'
import {
  createInitialResources,
  getResourceTotals,
  resourceTypes,
  runMountChurn,
  setResourceMode,
  toggleResource as toggleResourceState,
} from './lab-state.js'
import './App.css'

const checklistGroups = [
  {
    title: 'Effects',
    icon: '⟳',
    checks: [
      'Every effect that starts something returns a cleanup function.',
      'Cleanup mirrors the setup exactly — no extra or missing steps.',
      'Dependencies include every value the effect reads from props or state.',
      'No cleanup is skipped by an early return on a conditional branch.',
    ],
  },
  {
    title: 'Timers',
    icon: '◷',
    checks: [
      'setInterval and setTimeout ids are cleared in the cleanup.',
      'Animation frames are cancelled with cancelAnimationFrame.',
      'Debounce and throttle helpers expose a cancel method that is called.',
    ],
  },
  {
    title: 'Listeners & subscriptions',
    icon: '◉',
    checks: [
      'The same function reference used in addEventListener is passed to remove.',
      'Socket, store and event-bus subscriptions call their unsubscribe on cleanup.',
      'In-flight requests are aborted, or late responses are ignored with a flag.',
    ],
  },
  {
    title: 'DOM & caches',
    icon: '⌘',
    checks: [
      'Refs are nulled or emptied during unmount when they hold nodes.',
      'No module-level array or map holds component-owned nodes.',
      'Optional caches use WeakMap or WeakRef so entries can be collected.',
      'Portals and observers are disconnected when the owning view goes away.',
    ],
  },
  {
    title: 'Verification',
    icon: '⌁',
    checks: [
      'Ten mount and unmount cycles leave the heap at its baseline.',
      'The second heap snapshot shows no detached nodes for the view.',
      'The Performance monitor shows a flat listener count after navigation.',
    ],
  },
]

const fixExamples = {
  interval: {
    label: 'Interval',
    icon: '◷',
    note: 'The interval keeps a closure over setTicks, and that closure keeps the whole fiber tree reachable. Clearing it in cleanup is the entire fix.',
    before: `useEffect(() => {
  const id = setInterval(() => {
    setTicks((value) => value + 1);
  }, 1000);

  // nothing returned: the clock
  // outlives the component
}, []);`,
    after: `useEffect(() => {
  const id = setInterval(() => {
    setTicks((value) => value + 1);
  }, 1000);

  return () => clearInterval(id);
}, []);`,
  },
  listeners: {
    label: 'Listeners',
    icon: '◉',
    note: 'A listener is a reference held by window. Remove the exact same function on teardown, or the browser keeps the closure alive.',
    before: `useEffect(() => {
  window.addEventListener("resize", () => {
    setWidth(window.innerWidth);
  });
}, []);`,
    after: `useEffect(() => {
  const onResize = () => setWidth(window.innerWidth);
  window.addEventListener("resize", onResize);

  return () => {
    window.removeEventListener("resize", onResize);
  };
}, []);`,
  },
  subscription: {
    label: 'Subscription',
    icon: '♧',
    note: 'Subscriptions often hide behind a clean API. Keep the unsubscribe handle and call it in the effect cleanup.',
    before: `useEffect(() => {
  feed.subscribe((message) => {
    setMessages((items) => [...items, message]);
  });
}, [feed]);`,
    after: `useEffect(() => {
  const unsubscribe = feed.subscribe((message) => {
    setMessages((items) => [...items, message]);
  });

  return () => unsubscribe();
}, [feed]);`,
  },
  dom: {
    label: 'Detached DOM',
    icon: '⌘',
    note: 'A detached node is collectible only when nothing points to it. Don’t keep component-owned elements in a long-lived cache.',
    before: `const rowCache = []; // module scope

function addRow(label) {
  const row = document.createElement("li");
  row.textContent = label;
  rowCache.push(row);
  return row;
}`,
    after: `function addRow(label) {
  const row = document.createElement("li");
  row.textContent = label;
  return row;
}

useEffect(() => {
  return () => rowRef.current?.replaceChildren();
}, []);`,
  },
}

const profilerSteps = [
  {
    title: 'Record a baseline',
    text: 'Open DevTools → Memory with the view closed and take a heap snapshot. That number is your floor; everything above it after a session is a candidate leak.',
  },
  {
    title: 'Churn the view ten times',
    text: "Mount and unmount the page without reloading the tab. Use the lab's churn button for a repeatable sequence — reloading resets the heap and hides the bug.",
  },
  {
    title: 'Force garbage collection',
    text: 'Click the bin icon in the Memory panel before sampling. Without a forced GC you are photographing objects that are simply waiting to be collected.',
  },
  {
    title: 'Compare snapshots',
    text: 'Take a second snapshot and switch the view to Comparison. Filter by Detached, then by your component or class name to see what survived the unmount.',
  },
  {
    title: 'Walk the retainer path',
    text: 'Expand a retained object and read the chain upward. It always ends in a real root: a module variable, a listener, or a timer you forgot to clear.',
  },
]

function Icon({ children, className = '' }) {
  return <span className={`icon ${className}`} aria-hidden="true">{children}</span>
}

function Brand() {
  return (
    <a className="brand" href="#top" aria-label="teardown.lab home">
      <span className="brand-mark" aria-hidden="true">
        <svg viewBox="0 0 24 24" fill="none">
          <path d="m9.5 14.5 1.4-1.4a3.4 3.4 0 0 0-4.8-4.8l-2 2a3.4 3.4 0 0 0 4.8 4.8" />
          <path d="m14.5 9.5-1.4 1.4a3.4 3.4 0 0 0 4.8 4.8l2-2a3.4 3.4 0 0 0-4.8-4.8" />
          <path d="m8.7 15.3 6.6-6.6" />
        </svg>
      </span>
      <span>teardown<span className="brand-accent">.lab</span></span>
    </a>
  )
}

function Header() {
  return (
    <header className="site-header">
      <div className="header-inner">
        <Brand />
        <nav className="main-nav" aria-label="Main navigation">
          <a href="#brief">The brief</a>
          <a href="#lab">Live lab</a>
          <a href="#fix">The fix</a>
          <a href="#profiler">Profiler</a>
          <a href="#checklist">Checklist</a>
        </nav>
        <a className="button button-primary header-cta" href="#lab">Open the lab</a>
      </div>
    </header>
  )
}

function App() {
  const [resources, setResources] = useState(createInitialResources)
  const [activeFix, setActiveFix] = useState('interval')
  const [checked, setChecked] = useState({})
  const [churnCount, setChurnCount] = useState(0)

  const totals = useMemo(() => getResourceTotals(resources), [resources])

  const totalHandles = totals.intervals + totals.listeners + totals.subscriptions + totals.trees
  const checkedCount = Object.values(checked).filter(Boolean).length
  const allChecks = checklistGroups.flatMap((group) => group.checks)
  const progress = Math.round((checkedCount / allChecks.length) * 100)

  function toggleResource(id) {
    setResources((current) => toggleResourceState(current, id))
  }

  function changeMode(id, nextMode) {
    setResources((current) => setResourceMode(current, id, nextMode))
  }

  function runChurn() {
    setResources((current) => runMountChurn(current))
    setChurnCount((count) => count + 10)
  }

  function resetLab() {
    setResources(createInitialResources())
    setChurnCount(0)
  }

  function toggleCheck(key) {
    setChecked((current) => ({ ...current, [key]: !current[key] }))
  }

  return (
    <div id="top">
      <Header />
      <main>
        <section className="hero section-shell">
          <div className="hero-copy">
            <p className="eyebrow"><span className="status-dot" /> Front-end reliability · case study</p>
            <h1>Components that<br />leave <em>nothing</em> behind.</h1>
            <p className="hero-description">
              Most leaks in a React app are not clever. They are a timer, a listener, a subscription
              or a cached node that nobody stopped. This lab mounts each one, unmounts it, and
              counts exactly what survives — then fixes it in a single returned function.
            </p>
            <div className="hero-actions">
              <a className="button button-primary button-large" href="#lab">Run the live lab <span aria-hidden="true">→</span></a>
              <a className="button button-secondary button-large" href="#fix">Compare the fix</a>
            </div>
            <div className="hero-meta">
              <div><span>Role</span><strong>Front-end engineer</strong></div>
              <div><span>Stack</span><strong>React 19 · TypeScript · Vite</strong></div>
              <div><span>Method</span><strong>Effect cleanup + memory profiler</strong></div>
            </div>
          </div>
          <aside className="monitor-card" aria-label="Live leak monitor">
            <div className="monitor-topline">
              <p className="eyebrow"><span className="status-dot" /> Live leak monitor</p>
              <span className="mono tiny">this tab</span>
            </div>
            <div className="monitor-number">{(14.2 + totalHandles * 0.18).toFixed(1)} <span>MB retained (modelled)</span></div>
            <div className="monitor-grid">
              {resourceTypes.map((resource) => (
                <div className="monitor-metric" key={resource.id}>
                  <Icon>{resource.icon}</Icon>
                  <strong className="mono">{totals[resource.id]}</strong>
                  <span>{resource.id === 'trees' ? 'Detached trees' : resource.id}</span>
                </div>
              ))}
            </div>
            <div className="monitor-foot">
              <span>{totalHandles === 0 ? 'Nothing retained. Good.' : `${totalHandles} simulated handles retained.`}</span>
              <a href="#lab">Reproduce it</a>
            </div>
          </aside>
        </section>

        <section className="brief-section section-shell" id="brief">
          <div className="brief-copy">
            <p className="eyebrow">The brief</p>
            <h2>The tab gets slower every time you navigate.</h2>
            <p>Nothing in the app is broken. Every page renders, every test passes, and the bug report is just a feeling: <em>“it got heavy.”</em> Behind that feeling sits a component that mounted, unmounted, and left something running.</p>
            <p>The goal here was not to optimise rendering. It was to make ownership explicit: every resource a component creates should be released in the same effect that created it, and the release should be provable in the browser profiler.</p>
            <blockquote>
              “The heap should return to baseline after a thousand mount cycles. If it does not, the component is still holding something.”
              <cite>The acceptance rule for this build</cite>
            </blockquote>
          </div>
          <div className="leak-types">
            {[
              ['◷', 'Timers that never stop', 'setInterval keeps calling setState on a component that no longer exists. Nothing crashes — the work simply keeps happening every second.'],
              ['◉', 'Listeners that stack', 'Each mount adds another resize and scroll handler with a fresh closure. After a dozen navigations the browser is running a dozen of them.'],
              ['♧', 'Subscriptions that keep writing', 'A socket or store handler stays registered, receiving events for a view the user closed four screens ago.'],
              ['⌘', 'Detached nodes that are never collected', 'Rows, canvases and parsed payloads cached in module scope keep their whole subtree reachable long after the view is gone.'],
            ].map(([icon, title, text]) => (
              <article className="leak-type-card" key={title}>
                <Icon className="icon-green">{icon}</Icon>
                <h3>{title}</h3>
                <p>{text}</p>
              </article>
            ))}
          </div>
          <div className="brief-stats">
            <div><strong>1</strong><span>handle leaked per mount</span></div>
            <div><strong>12×</strong><span>duplicate handlers after a session</span></div>
            <div><strong>0</strong><span>errors thrown — just a slower tab</span></div>
          </div>
        </section>

        <section className="lab-section" id="lab">
          <div className="section-shell">
            <div className="section-heading lab-heading">
              <div>
                <p className="eyebrow">The lab</p>
                <h2>Mount it, unmount it, watch what stays.</h2>
                <p>Every card below owns one real resource. Start in <strong>Leaky</strong>, mount and unmount a few times, then run the churn. Switch to <strong>Fixed</strong> and the same sequence should return the counters to zero.</p>
              </div>
              <div className="lab-actions">
                <button className="button button-primary" onClick={runChurn}>Run 10× mount churn</button>
                <button className="button button-secondary" onClick={resetLab}>Unmount all &amp; reset</button>
              </div>
            </div>
            <div className="resource-grid">
              {resourceTypes.map((resource) => {
                const state = resources[resource.id]
                const count = totals[resource.id]
                return (
                  <article className="resource-card" key={resource.id}>
                    <div className="resource-title-row">
                      <Icon>{resource.icon}</Icon>
                      <div className="resource-title">
                        <h3>{resource.title}</h3>
                        <p>{resource.description}</p>
                      </div>
                      <div className="mode-toggle" role="group" aria-label={`${resource.title} mode`}>
                        <button className={state.mode === 'leaky' ? 'selected' : ''} aria-pressed={state.mode === 'leaky'} onClick={() => changeMode(resource.id, 'leaky')}>Leaky</button>
                        <button className={state.mode === 'fixed' ? 'selected' : ''} aria-pressed={state.mode === 'fixed'} onClick={() => changeMode(resource.id, 'fixed')}>Fixed</button>
                      </div>
                    </div>
                    <div className={`resource-demo ${state.mounted ? 'is-mounted' : ''}`}>
                      <span className={`demo-dot ${state.mounted ? 'live' : ''}`} />
                      <span>
                        {state.mounted
                          ? resource.id === 'intervals'
                            ? 'Interval running. It will tick until you unmount.'
                            : resource.id === 'listeners'
                              ? 'Resize and scroll listeners are attached.'
                              : resource.id === 'subscriptions'
                                ? 'Subscription connected. Waiting for updates…'
                                : '40 rows rendered and held by the cache.'
                          : count > 0
                            ? state.mode === 'leaky' ? resource.leakCopy : resource.fixedCopy
                            : 'Not mounted. Nothing from this card should be alive.'}
                      </span>
                      {state.mounted && resource.id === 'intervals' && <span className="tick-pulse" aria-hidden="true" />}
                    </div>
                    <div className="resource-footer">
                      <div>
                        <strong className="resource-count mono">{count}</strong>
                        <span className="eyebrow">{resource.unit}</span>
                      </div>
                      <button className="button button-primary mount-button" onClick={() => toggleResource(resource.id)}>
                        {state.mounted ? 'Unmount' : 'Mount'}
                      </button>
                    </div>
                  </article>
                )
              })}
            </div>

            <div className="lab-summary-grid">
              <article className="footprint-card">
                <div className="card-kicker-row">
                  <p className="eyebrow">Session footprint</p>
                  <span className={`health-pill ${totalHandles ? 'warning' : ''}`}>{(14.2 + totalHandles * 0.18).toFixed(1)} MB</span>
                </div>
                <h3>What the heap keeps holding</h3>
                <div className="footprint-number mono">{(14.2 + totalHandles * 0.18).toFixed(1)} <span>MB retained · {totalHandles} live handles</span></div>
                <div className="chart" role="img" aria-label={`Modelled memory footprint. ${totalHandles} handles retained after ${churnCount} churn cycles.`}>
                  <div className="chart-gridlines"><i /><i /><i /><i /></div>
                  <svg viewBox="0 0 640 112" preserveAspectRatio="none" aria-hidden="true">
                    <defs>
                      <linearGradient id="chartFill" x1="0" x2="0" y1="0" y2="1">
                        <stop offset="0%" stopColor="#df663d" stopOpacity=".2" />
                        <stop offset="100%" stopColor="#df663d" stopOpacity="0" />
                      </linearGradient>
                    </defs>
                    <path d={`M0,${Math.max(14, 92 - Math.min(totalHandles, 80) * 0.8)} ${Array.from({ length: 10 }, (_, index) => {
                      const x = (index + 1) * 64
                      const value = Math.max(14, 92 - Math.min(Math.round(totalHandles * (index + 1) / 10), 80) * 0.8)
                      return `L${x},${value}`
                    }).join(' ')} L640,112 L0,112 Z`} fill="url(#chartFill)" />
                    <path d={`M0,${Math.max(14, 92 - Math.min(totalHandles, 80) * 0.8)} ${Array.from({ length: 10 }, (_, index) => {
                      const x = (index + 1) * 64
                      const value = Math.max(14, 92 - Math.min(Math.round(totalHandles * (index + 1) / 10), 80) * 0.8)
                      return `L${x},${value}`
                    }).join(' ')}`} fill="none" stroke="#df663d" strokeWidth="2" vectorEffect="non-scaling-stroke" />
                  </svg>
                </div>
                <p className="chart-caption">The curve is a model driven by the live counters above, not a real heap read. Your DevTools memory snapshot stays the source of truth once you collect garbage.</p>
              </article>
              <article className="readout-card">
                <p className="eyebrow">How to read it</p>
                <h3>Four counters, one rule</h3>
                <p>A mounted component may own resources. An unmounted one owns nothing. Each counter increments when a resource is created and decrements only inside a cleanup function — so a value that keeps climbing after unmount is a leak you can point at.</p>
                <div className="counter-list">
                  {resourceTypes.map((resource) => (
                    <div key={resource.id}><Icon>{resource.icon}</Icon><span className="mono">{totals[resource.id]} {resource.id === 'trees' ? 'detached trees' : resource.id}</span></div>
                  ))}
                </div>
                <div className="live-handles"><span className="eyebrow">Live handles</span><strong className="mono">{totalHandles}</strong></div>
              </article>
            </div>
          </div>
        </section>

        <section className="fix-section" id="fix">
          <div className="section-shell">
            <p className="eyebrow">The fix, line by line</p>
            <h2>Cleanup is not a habit. It is a contract.</h2>
            <p className="section-intro">An effect that starts something must also be able to stop it. Four patterns, four teardowns — the difference is always one returned function.</p>
            <div className="fix-tabs" role="tablist" aria-label="Leak fix examples">
              {Object.entries(fixExamples).map(([key, example]) => (
                <button
                  className={`fix-tab ${activeFix === key ? 'active' : ''}`}
                  id={`tab-${key}`}
                  key={key}
                  role="tab"
                  aria-selected={activeFix === key}
                  aria-controls="fix-panel"
                  onClick={() => setActiveFix(key)}
                >
                  <span aria-hidden="true">{example.icon}</span>{example.label}
                </button>
              ))}
            </div>
            <div className="code-comparison" id="fix-panel" role="tabpanel" aria-labelledby={`tab-${activeFix}`}>
              <article className="code-card">
                <div className="code-title"><strong>Leaks</strong><span className="code-badge bad">Before</span></div>
                <pre><code>{fixExamples[activeFix].before}</code></pre>
              </article>
              <article className="code-card">
                <div className="code-title"><strong>Cleans up</strong><span className="code-badge good">After</span></div>
                <pre><code>{fixExamples[activeFix].after}</code></pre>
              </article>
            </div>
            <div className="fix-note"><Icon className="icon-green">✦</Icon><p>{fixExamples[activeFix].note}</p></div>
          </div>
        </section>

        <section className="profiler-section section-shell" id="profiler">
          <div className="section-heading">
            <div>
              <p className="eyebrow">Measuring it</p>
              <h2>Five steps to prove it in the profiler.</h2>
              <p>A leak you cannot demonstrate is a rumour. This is the sequence used to verify each of the four fixes above, in Chrome DevTools, in about two minutes.</p>
            </div>
          </div>
          <div className="profiler-grid">
            <ol className="step-list">
              {profilerSteps.map((step, index) => (
                <li key={step.title}>
                  <span className="step-number mono">{String(index + 1).padStart(2, '0')}</span>
                  <div><h3>{step.title}</h3><p>{step.text}</p></div>
                </li>
              ))}
            </ol>
            <div className="profiler-asides">
              <article className="clean-card">
                <p className="eyebrow"><Icon className="icon-green">✓</Icon> What a clean teardown looks like</p>
                <ul>
                  <li>Heap returns to the baseline after GC, not to a new plateau.</li>
                  <li>Detached HTMLDivElement count drops back to the same number it started at.</li>
                  <li>Listeners counter in the Performance monitor stays flat across navigation.</li>
                  <li>No objects tagged with your component name appear in the second snapshot.</li>
                </ul>
              </article>
              <article className="tabs-card">
                <p className="eyebrow">Two tabs worth knowing</p>
                <div><strong className="mono">Memory → Detached elements</strong><p>Lists DOM nodes that are out of the document but still referenced. Faster than a full snapshot for this class of bug.</p></div>
                <div><strong className="mono">Performance monitor → JS heap / DOM nodes</strong><p>A sawtooth that climbs instead of settling is the fingerprint of repeated mounts with missing cleanup.</p></div>
              </article>
            </div>
          </div>
        </section>

        <section className="checklist-section section-shell" id="checklist">
          <div className="checklist-heading">
            <div>
              <p className="eyebrow">Review before merging</p>
              <h2>The teardown checklist.</h2>
              <p>Seventeen checks used on every component that owns a resource. Work through them on a review and most lifetime bugs never reach a profiler.</p>
            </div>
            <div className="progress-card">
              <div className="progress-label"><span className="eyebrow">Progress</span><strong className="mono">{checkedCount}/{allChecks.length}</strong></div>
              <div className="progress-track"><span style={{ width: `${progress}%` }} /></div>
              <p>{progress}% verified. Every unchecked line is a possible retainer.</p>
            </div>
          </div>
          <div className="checklist-grid">
            {checklistGroups.map((group) => (
              <article className="checklist-card" key={group.title}>
                <h3><Icon>{group.icon}</Icon>{group.title}</h3>
                <ul>
                  {group.checks.map((text, index) => {
                    const key = `${group.title}-${index}`
                    return (
                      <li key={key}>
                        <label className={checked[key] ? 'is-checked' : ''}>
                          <input type="checkbox" checked={Boolean(checked[key])} onChange={() => toggleCheck(key)} />
                          <span className="custom-check" aria-hidden="true" />
                          <span>{text}</span>
                        </label>
                      </li>
                    )
                  })}
                </ul>
              </article>
            ))}
            <article className="house-rule-card">
              <p className="eyebrow">House rule</p>
              <h3>If an effect opens a door, it must close it in the same function.</h3>
              <p>Cleanup belongs next to setup, not in a separate unmount handler that future edits will forget. One effect, one resource, one returned function.</p>
              <div className="house-rule-actions">
                <button className="button button-secondary" onClick={() => setChecked({})}>Reset checklist</button>
                <a className="button button-primary" href="#lab">Test it in the lab</a>
              </div>
            </article>
          </div>
        </section>

        <section className="outcome-section">
          <div className="outcome-content section-shell">
            <p className="eyebrow">The outcome</p>
            <h2>The tenth visit should feel like the first.</h2>
            <p>With every teardown in place, a thousand mount cycles return the heap to its baseline: no orphaned clocks, no stacked handlers, no detached rows waiting on a module array. The proof is a flat line in the profiler — and a page that behaves the same on the tenth visit as it did on the first.</p>
            <div className="hero-actions">
              <a className="button button-light button-large" href="#lab">Churn the lab yourself <span aria-hidden="true">→</span></a>
              <a className="button button-outline-light button-large" href="#checklist">Take the checklist</a>
            </div>
          </div>
        </section>
      </main>
      <footer className="site-footer">
        <div className="footer-grid section-shell">
          <div className="footer-about">
            <Brand />
            <p>A working case study on component lifetimes: four leak classes, four cleanups, and the profiler sequence that verifies each one.</p>
            <span>Built with React 19, CSS and Vite.</span>
          </div>
          <div><p className="eyebrow">Sections</p><a href="#brief">The brief</a><a href="#lab">Live lab</a><a href="#fix">The fix</a><a href="#profiler">Profiler walkthrough</a><a href="#checklist">Teardown checklist</a></div>
          <div><p className="eyebrow">Reference</p><a href="#checklist">Teardown checklist</a><a href="#fix">React effect cleanup</a><a href="#profiler">Chrome memory profiler</a></div>
        </div>
      </footer>
    </div>
  )
}

export default App
