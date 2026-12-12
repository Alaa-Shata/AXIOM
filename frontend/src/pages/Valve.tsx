import { EventFeed } from '../components/events'
import { Panel } from '../components/ui'
import { PositionReadout, ValveControls, ValveGauge } from '../components/valve'

export default function Valve() {
  return (
    <div className="grid gap-4 lg:grid-cols-[1.3fr_1fr]">
      <Panel title="Valve position"><ValveGauge /><PositionReadout /></Panel>
      <Panel title="Control"><ValveControls /></Panel>
      <Panel title="Recent events" className="lg:col-span-2"><EventFeed limit={8} /></Panel>
    </div>
  )
}
