import AppearanceSettings from '@/components/settings/AppearanceSettings'
import ApplicationPanel from '@/components/settings/ApplicationPanel'
import ConnectionPanel from '@/components/settings/ConnectionPanel'
import ReferenceDriverSettings from '@/components/settings/ReferenceDriverSettings'
import VoiceSettings from '@/components/settings/VoiceSettings'

export default function Settings() {
  return (
    // Two columns once there is room: a control is never far from what it sets
    <div className="@container p-4">
      <div className="grid grid-cols-1 items-start gap-4 @4xl:grid-cols-2">
        <div className="space-y-4">
          <ConnectionPanel />
          <ReferenceDriverSettings />
          <ApplicationPanel />
        </div>
        <div className="space-y-4">
          <AppearanceSettings />
          <VoiceSettings />
        </div>
      </div>
    </div>
  )
}
