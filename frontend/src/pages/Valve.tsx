import { useState } from 'react'
import { EventFeed } from '../components/events'
import { Panel } from '../components/ui'
import { PositionReadout, ValveControls, ValveGauge } from '../components/valve'

export default function Valve() {
  const [preview, setPreview] = useState<number>()
  return (
    <div className="space-y-8">
      <div className="grid gap-6 lg:grid-cols-[1fr_21rem] xl:grid-cols-[1fr_25rem]">
        <section className="min-w-0 rounded-[3px] border border-line bg-soot">
          <h2 className="sr-only">Valve position</h2>
          <div className="mx-auto max-w-[60rem] px-2 pt-6 sm:px-6"><ValveGauge preview={preview} /></div>
          <div className="px-4 pb-2 pt-3 sm:px-6"><PositionReadout wide /></div>
        </section>
        <Panel title="Control">
          <ValveControls onPick={setPreview} />
          <p className="mt-5 border-t border-line pt-4 text-dim">The dashed mark on the scale is the angle you are choosing. The brass pointer moves only when the device has acknowledged it.</p>
        </Panel>
      </div>
      <Panel title="Recent events" kind="open"><EventFeed limit={8} /></Panel>
    </div>
  )
}
