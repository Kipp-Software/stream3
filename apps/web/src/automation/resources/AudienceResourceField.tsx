import { useState } from "react";
import type { AudienceResources } from "@stream3/contracts";
import { Braces, List } from "lucide-react";
import { SearchPicker } from "../../ui/SearchPicker";
import { Button } from "../../ui/Button";
import { Field } from "../../ui/Field";
import { Text } from "../../ui/Text";
import { TemplateInput } from "../editor/TemplateInput";
import { automationForm } from "../form.styles";
import type { AudienceResourceState } from "./useAudienceResource";
type ResourceOption = { key: string; label: string; detail?: string };
export function AudienceResourceField({
  resource,
  predictionId,
  label,
  value,
  onChange,
  onReward,
  manageableOnly = true,
}: {
  resource: AudienceResourceState;
  predictionId?: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  manageableOnly?: boolean;
  onReward?: (reward: AudienceResources["rewards"][number]) => void;
}) {
  const data = resource.status === "ready" ? resource.data : null;
  const section = data?.section;
  const error = resource.status === "failed" ? resource.error : "";
  const [custom, setCustom] = useState(value.includes("{{"));
  const options: ResourceOption[] = !data
    ? []
    : section === "rewards"
      ? (data.section === "rewards" ? data.data : [])
          .filter((reward) => !manageableOnly || reward.manageable !== false)
          .map((reward) => ({
            key: reward.id,
            label: reward.title,
            detail: `${reward.cost.toLocaleString()} points`,
          }))
      : section === "polls"
        ? (data.section === "polls" ? data.data : []).map((poll) => ({
            key: poll.id,
            label: poll.title,
            detail: poll.status.toLowerCase(),
          }))
        : section === "predictions"
          ? predictionId !== undefined
            ? (
                (data.section === "predictions" ? data.data : []).find(
                  (item) => item.id === predictionId,
                )?.outcomes ?? []
              ).map((outcome) => ({ key: outcome.id, label: outcome.title }))
            : (data.section === "predictions" ? data.data : []).map(
                (prediction) => ({
                  key: prediction.id,
                  label: prediction.title,
                  detail: prediction.status.toLowerCase(),
                }),
              )
          : (data.section === "redemptions" ? data.data : []).map(
              (redemption) => ({
                key: redemption.id,
                label: redemption.user,
                detail: redemption.input || "Pending",
              }),
            );
  return (
    <>
      <Field label={label} layout="row" xstyle={automationForm.field}>
        {custom ? (
          <TemplateInput label={label} value={value} onChange={onChange} />
        ) : (
          <SearchPicker
            disabled={resource.status !== "ready"}
            label={label}
            searchLabel={`Find ${label.toLowerCase()}`}
            options={options}
            value={options.find((item) => item.key === value)}
            fallback={value || `Choose ${label.toLowerCase()}`}
            onSelect={(item) => {
              const reward =
                data?.section === "rewards"
                  ? data.data.find((reward) => reward.id === item.key)
                  : undefined;
              if (reward && onReward) onReward(reward);
              else onChange(item.key);
            }}
          />
        )}
      </Field>
      <Button size="small" variant="quiet" onClick={() => setCustom(!custom)}>
        {custom ? <List size={12} /> : <Braces size={12} />}
        {custom ? "Choose resource" : "Use variable"}
      </Button>
      {!custom && error && (
        <Text tone="warning" size="small">
          {error}
        </Text>
      )}
    </>
  );
}
