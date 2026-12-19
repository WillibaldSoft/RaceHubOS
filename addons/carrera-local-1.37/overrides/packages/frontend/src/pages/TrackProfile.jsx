import { formatDecimal } from "@addon/source/packages/frontend/src/lib/formatDecimal.js";
import { readTrackPlan } from "@racehubos/shared";
import { SavedRoomPlan } from "@addon/source/packages/frontend/src/components/tracks/SavedRoomPlan.jsx";
import TrackImageExport from "@addon/source/packages/frontend/src/components/tracks/TrackImageExport.jsx";
import { TrackPlanPreview } from "@addon/source/packages/frontend/src/components/tracks/TrackPlanPreview.jsx";
import { TrackPlanSummary } from "@addon/source/packages/frontend/src/components/tracks/TrackPlanSummary.jsx";
import { useState, useEffect, useCallback } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ArrowLeft } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ConfirmModal } from "../components/ui/Modal";
import { RecordsList } from "../components/RecordDisplays";
import TrackFormModal from "../components/track/TrackFormModal";
import TrackIdentity from "../components/track/TrackIdentity";
import TrackProfileActions from "../components/track/TrackProfileActions";
import TrackRecord from "../components/track/TrackRecord";
import TrackRecentSessions from "../components/track/TrackRecentSessions";
import { pictureName, withViewTransition } from "@/lib/viewTransition";

const API_URL = import.meta.env.VITE_API_URL || "";

export default function TrackProfile() {
  const { t } = useTranslation("tracks");
  const { id } = useParams();
  const navigate = useNavigate();
  const [track, setTrack] = useState(null);
  const [loading, setLoading] = useState(true);
  const [resetting, setResetting] = useState(false);
  const [showEdit, setShowEdit] = useState(false);
  const [showCopy, setShowCopy] = useState(false);
  const [showResetConfirm, setShowResetConfirm] = useState(false);

  const loadTrack = useCallback(
    (signal) => {
      return fetch(`${API_URL}/api/tracks/${id}`, { signal })
        .then((res) => (res.ok ? res.json() : null))
        .then((result) => {
          if (!signal?.aborted) setTrack(result?.data ?? null);
        })
        .catch((error) => {
          if (!signal?.aborted) console.error("Failed to load track:", error);
        })
        .finally(() => {
          if (!signal?.aborted) setLoading(false);
        });
    },
    [id],
  );

  useEffect(() => {
    const controller = new AbortController();
    loadTrack(controller.signal);
    return () => controller.abort();
  }, [loadTrack]);

  async function handleResetStats() {
    setShowResetConfirm(false);
    setResetting(true);
    try {
      const res = await fetch(`${API_URL}/api/tracks/${id}/reset-stats`, {
        method: "POST",
      });
      if (res.ok) loadTrack();
    } catch (error) {
      console.error("Failed to reset stats:", error);
    } finally {
      setResetting(false);
    }
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center h-full">
        <div className="animate-spin rounded-full size-10 border-b-2 border-primary" />
      </div>
    );
  }

  if (!track) {
    return (
      <div className="p-8">
        <Button variant="ghost" onClick={() => navigate("/tracks")}>
          <ArrowLeft className="size-4" /> {t("common:back")}
        </Button>
        <p className="text-center text-muted-foreground mt-8">
          {t("profile.notFound")}
        </p>
      </div>
    );
  }

  // Deleting from the profile: the entity is soft-deleted, then we leave the page
  async function handleDelete() {
    try {
      await fetch(`${API_URL}/api/tracks/${track.id}`, { method: "DELETE" });
    } finally {
      navigate("/tracks");
    }
  }

  return (
    <div className="h-full flex flex-col">
      {/* Header */}
      <div className="border-b px-4 py-3 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Button
            variant="ghost"
            size="sm"
            // The picture flies back to its line or card
            onClick={() =>
              withViewTransition(
                () => navigate("/tracks"),
                pictureName("track", id),
              )
            }
          >
            <ArrowLeft className="size-4" />
          </Button>
          <TrackIdentity track={track} />
        </div>
        {readTrackPlan(track.layout) && (
          <Button
            data-testid="copy-track"
            variant="outline"
            size="sm"
            onClick={() => setShowCopy(true)}
          >
            {t("room.copy")}
          </Button>
        )}
        <TrackProfileActions
          track={track}
          resetting={resetting}
          onEdit={() => setShowEdit(true)}
          onResetStats={() => setShowResetConfirm(true)}
          onDelete={handleDelete}
        />
      </div>

      {showCopy && (
        <TrackFormModal
          referenceTrack={track}
          onClose={(saved) => {
            setShowCopy(false);
            if (saved?.id) navigate(`/tracks/${saved.id}`);
          }}
        />
      )}
      {showEdit && (
        <TrackFormModal
          track={track}
          onClose={() => {
            setShowEdit(false);
            loadTrack();
          }}
        />
      )}

      <ConfirmModal
        open={showResetConfirm}
        onClose={() => setShowResetConfirm(false)}
        onConfirm={handleResetStats}
        title={t("common:resetStatsTitle")}
        message={t("profile.resetStatsMessage")}
        confirmLabel={t("common:reset")}
      />

      {/* Content */}
      <div className="flex-1 overflow-auto p-4 space-y-4">
        {readTrackPlan(track.layout) && (
          <section className="space-y-3">
            <TrackImageExport name={track.name}>
              <TrackPlanPreview plan={readTrackPlan(track.layout)} />
            </TrackImageExport>
            <TrackPlanSummary plan={readTrackPlan(track.layout)} />
            <SavedRoomPlan
              plan={readTrackPlan(track.layout)}
              name={track.name}
            />
          </section>
        )}
        <TrackRecord track={track} />

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Records */}
          <RecordsList
            title={t("common:topRecords")}
            records={track.records}
            hide="track"
          />

          <TrackRecentSessions track={track} />
        </div>
      </div>
    </div>
  );
}
