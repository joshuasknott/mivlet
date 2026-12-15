import type { MivletAgentProfile } from "@mivlet/protocol";
import { CalendarBlank } from "@phosphor-icons/react/dist/csr/CalendarBlank";
import { Lightbulb } from "@phosphor-icons/react/dist/csr/Lightbulb";
import { PencilSimple } from "@phosphor-icons/react/dist/csr/PencilSimple";
import { ProfileAgentAvatar } from "../agents/agent-icons";
import "./conversation-welcome.css";

const suggestions = [
  { label: "Plan my day", icon: <CalendarBlank size={19} aria-hidden="true" />, prompt: "Help me plan my day. Start by asking about my priorities and the time I have available." },
  { label: "Explore an idea", icon: <Lightbulb size={19} aria-hidden="true" />, prompt: "Help me think through an idea. Ask me what I have in mind, then explore the possibilities with me." },
  { label: "Draft something", icon: <PencilSimple size={19} aria-hidden="true" />, prompt: "Help me write a first draft. Ask me what it is for, who will read it, and the tone I want." },
];

export function ConversationWelcome({ agent }: { agent: MivletAgentProfile }) {
  return <div className="team-conversation-welcome">
    <ProfileAgentAvatar agent={agent} iconSize={56} motion="quiet" />
    <h1>What are we working on?</h1>
    <p>Make a plan, explore an idea, or start something new.</p>
  </div>;
}

export function ConversationStarters({ onChoose }: { onChoose: (prompt: string) => void }) {
  return <div className="conversation-starters" role="group" aria-label="Ideas to get started">
    {suggestions.map(({ label, icon, prompt }) => <button key={label} type="button" onClick={() => onChoose(prompt)}>
      {icon}<span>{label}</span>
    </button>)}
  </div>;
}
