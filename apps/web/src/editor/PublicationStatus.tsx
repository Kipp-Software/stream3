import { useState } from "react";
import type { PublicationDeployment } from "@stream3/contracts";
import { ArrowUpRight } from "lucide-react";
import { Text } from "../ui/Text";
import { Button } from "../ui/Button";
import { Dialog, DialogActions } from "../ui/Dialog";

export function PublicationStatus({
  deployment,
}: {
  deployment: PublicationDeployment;
}) {
  switch (deployment.status) {
    case "none":
    case "active":
    case "released":
      return null;
    case "pending":
      return (
        <Text as="output" paragraph tone="muted" size="caption">
          {deployment.version === null
            ? "Removing published output…"
            : "Publishing…"}
        </Text>
      );
    case "failed":
    case "rejected":
      return (
        <Text as="p" tone="danger" size="caption" role="alert">
          Couldn’t publish: {deployment.error}
        </Text>
      );
  }
}

/** Publishing always uses the current draft. Only an uncertain OBS result needs confirmation. */
export function PublishButton({
  deployment,
  disabled,
  onPublish,
  republish = false,
}: {
  deployment: PublicationDeployment;
  disabled: boolean;
  onPublish: (confirmedOperationId?: string) => void | Promise<unknown>;
  republish?: boolean;
}) {
  const [confirmation, setConfirmation] = useState<string>();
  const [publishing, setPublishing] = useState(false);
  const failedOperation =
    deployment.status === "failed" ? deployment.operationId : undefined;
  if (confirmation !== undefined && confirmation !== failedOperation)
    setConfirmation(undefined);
  const publish = async (confirmedOperationId?: string) => {
    if (disabled || publishing) return;
    setPublishing(true);
    try {
      await onPublish(confirmedOperationId);
    } finally {
      setPublishing(false);
      setConfirmation(undefined);
    }
  };
  return (
    <>
      <Button
        type="button"
        variant="primary"

        disabled={disabled || deployment.status === "pending"}
        loading={publishing}
        onClick={() =>
          failedOperation ? setConfirmation(failedOperation) : publish()
        }
      >
        <ArrowUpRight size={14} />{" "}
        {republish ? "Republish as latest" : "Publish"}
      </Button>
      {confirmation && (
        <Dialog
          title="Check the scene before publishing"
          busy={publishing}
          onClose={() => setConfirmation(undefined)}
        >
          <Text as="p">
            The previous publish may have changed the scene. Review it and
            restore any unwanted changes. Then publish the current draft.
          </Text>
          <DialogActions>
            <Button
              disabled={publishing}
              onClick={() => setConfirmation(undefined)}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              disabled={disabled || confirmation !== failedOperation}
              loading={publishing}
              onClick={() => publish(confirmation)}
            >
              I checked the scene — publish
            </Button>
          </DialogActions>
        </Dialog>
      )}
    </>
  );
}
