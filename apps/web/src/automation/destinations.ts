import {
  Braces,
  Gift,
  Keyboard,
  ListOrdered,
  MessageSquare,
  Package,
  Piano,
  Quote,
  Upload,
  Volume2,
  Workflow,
} from "lucide-react";

export const automationViews = [
  { value: "actions", label: "Actions", icon: Workflow },
  { value: "commands", label: "Commands", icon: MessageSquare },
  { value: "audience", label: "Audience", icon: Gift },
  { value: "runs", label: "Queues & runs", icon: ListOrdered },
  { value: "sharing", label: "Data & sharing", icon: Package },
] as const;

export const sharingSections = [
  { value: "sounds", label: "Sounds", icon: Volume2 },
  { value: "controls", label: "Shortcuts & controls", icon: Keyboard },
  { value: "midi", label: "MIDI", icon: Piano },
  { value: "quotes", label: "Quotes", icon: Quote },
  { value: "values", label: "Values", icon: Braces },
  { value: "import", label: "Import", icon: Upload },
] as const;
