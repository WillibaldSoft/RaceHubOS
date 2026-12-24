import { useState } from "react";
import { useTranslation } from "react-i18next";
import { MapPin } from "lucide-react";
import {
  FormModal,
  TextField,
  PhotoUploadField,
  ColorPickerField,
} from "@/components/crud";
import AddonTrackEditor from "@addon/source/packages/frontend/src/addons/TrackPlannerHost.jsx";
import { useTrackPlanner } from "@addon/source/packages/frontend/src/addons/FeatureState.js";
import { readTrackPlan, trackPlanFields } from "@racehubos/shared";
const API_URL = import.meta.env.VITE_API_URL || "";
export default function TrackFormModal({ track, referenceTrack, onClose }) {
  const { t } = useTranslation("tracks");
  const [formData, setFormData] = useState({
    name:
      track?.name ||
      (referenceTrack ? t("room.copyName", { name: referenceTrack.name }) : ""),
    length: track?.length || "",
    corners: track?.corners || "",
    img: track?.img || "",
    color: track?.color || referenceTrack?.color || "#9333EA",
  });
  const { available: plannerAvailable } = useTrackPlanner();
  const [plan, setPlan] = useState(() =>
    readTrackPlan((track || referenceTrack)?.layout),
  );
  const [importAsNew, setImportAsNew] = useState(false);
  const [plannerExpanded, setPlannerExpanded] = useState(
    !!readTrackPlan((track || referenceTrack)?.layout),
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  async function handleSubmit(
    nextPlan = plan,
    nextName = formData.name,
    asNew = importAsNew,
  ) {
    if (plannerAvailable && nextPlan && !nextPlan.pieces.length) {
      setError(t("editor.empty"));
      return;
    }
    setSaving(true);
    setError("");
    try {
      const url =
        track && !asNew
          ? `${API_URL}/api/tracks/${track.id}`
          : `${API_URL}/api/tracks`;
      const res = await fetch(url, {
        method: track && !asNew ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: nextName,
          img: formData.img || null,
          length: formData.length ? parseFloat(formData.length) : null,
          corners: formData.corners ? parseInt(formData.corners) : null,
          color: formData.color,
          ...(plannerAvailable && nextPlan ? trackPlanFields(nextPlan) : {}),
        }),
      });
      if (res.ok) {
        const saved = await res.json();
        setSuccess(t("form.saved"));
        setTimeout(() => onClose(saved.data), 1500);
      } else {
        const data = await res.json();
        setError(data.error || t("common:saveError"));
      }
    } catch {
      setError(t("common:connectionError"));
    } finally {
      setSaving(false);
    }
  }

  return (
    <FormModal
      open
      onClose={onClose}
      size={plannerAvailable && plan && plannerExpanded ? "planner" : "lg"}
      title={track ? t("form.editTitle") : t("form.createTitle")}
      icon={<MapPin className="w-5 h-5 text-primary" />}
      hideFooter={plannerAvailable && !!plan && plannerExpanded}
      onSubmit={() => handleSubmit()}
      isEditing={!!track}
      saving={saving}
      error={error}
      success={success}
    >
      <TextField
        label={t("fields.name")}
        value={formData.name}
        onChange={(v) => setFormData((f) => ({ ...f, name: v }))}
        placeholder={t("form.namePlaceholder")}
        required
      />
      <PhotoUploadField
        label={t("form.photoLabel")}
        value={formData.img}
        onChange={(img) => setFormData((f) => ({ ...f, img }))}
        shape="rect"
        onError={setError}
        uploadType="tracks"
      />
      <ColorPickerField
        value={formData.color}
        onChange={(color) => setFormData((f) => ({ ...f, color }))}
      />
      <AddonTrackEditor
        onSave={(next) => handleSubmit(next.plan, next.name, next.importAsNew)}
        onImportNew={(name) => {
          setImportAsNew(true);
          setFormData((f) => ({ ...f, name }));
        }}
        trackName={formData.name}
        onNameChange={(name) => setFormData((f) => ({ ...f, name }))}
        value={plan}
        onChange={setPlan}
        expanded={plannerExpanded}
        onExpandedChange={setPlannerExpanded}
        onCancel={onClose}
        saving={saving}
        statusError={error}
        statusSuccess={success}
      />
      {(!plannerAvailable || !plan) && (
        <div className="grid grid-cols-2 gap-4">
          <TextField
            label={t("form.lengthLabel")}
            type="number"
            value={formData.length}
            onChange={(v) => setFormData((f) => ({ ...f, length: v }))}
            placeholder={t("form.lengthPlaceholder")}
          />
          <TextField
            label={t("fields.corners")}
            type="number"
            value={formData.corners}
            onChange={(v) => setFormData((f) => ({ ...f, corners: v }))}
            placeholder={t("form.cornersPlaceholder")}
          />
        </div>
      )}
    </FormModal>
  );
}
