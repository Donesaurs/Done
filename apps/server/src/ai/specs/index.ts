import type { TaskSpec } from "../types.ts";
import { briefingMorning } from "./briefing-morning.ts";
import { chatTurn } from "./chat-turn.ts";
import { classroomClassify } from "./classroom-classify.ts";
import { studyGuide } from "./study-guide.ts";

export type AnySpec = TaskSpec<any, any>;

export class SpecRegistry {
  private readonly specs = new Map<string, AnySpec>();

  constructor(specs: AnySpec[] = []) {
    for (const spec of specs) this.add(spec);
  }

  add(spec: AnySpec) {
    if (this.specs.has(spec.id)) throw new Error(`Task spec ${spec.id} is registered twice`);
    this.specs.set(spec.id, spec);
    return this;
  }

  get(id: string) {
    return this.specs.get(id);
  }

  list() {
    return [...this.specs.values()];
  }
}

export const builtInSpecs: AnySpec[] = [classroomClassify, studyGuide, briefingMorning, chatTurn];

export function createRegistry() {
  return new SpecRegistry(builtInSpecs);
}
