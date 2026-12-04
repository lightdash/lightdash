import type { AiProjectContextTypedObjectRef } from '@lightdash/common';
import { Knex } from 'knex';

export const AiAgentMemoryTableName = 'ai_agent_memory';
/** Which path retired the row; null while the row is not retired. */
export type AiAgentMemoryRetiredReason =
    | 'owner'
    | 'consolidation'
    | 'unresolved_objects';

export type DbAiAgentMemory = {
    ai_agent_memory_uuid: string;
    organization_uuid: string;
    project_uuid: string;
    agent_uuid: string | null;
    user_uuid: string | null;
    source_thread_uuid: string | null;
    slug: string;
    title: string;
    raw_memory: string;
    thread_summary: string | null;
    terms: string[];
    objects: AiProjectContextTypedObjectRef[];
    unresolved_objects: AiProjectContextTypedObjectRef[];
    status: 'active' | 'superseded' | 'retired' | 'promoted';
    scope: 'user' | 'project';
    retired_reason: AiAgentMemoryRetiredReason | null;
    superseded_by_uuid: string | null;
    generated_at: Date;
    cited_count: number;
    last_cited_at: Date | null;
    pulled_count: number;
    last_pulled_at: Date | null;
    created_at: Date;
    updated_at: Date;
};

type AiAgentMemoryJsonbWrite = {
    terms: string;
    objects: string;
    unresolved_objects: string;
};

export type AiAgentMemoryTable = Knex.CompositeTableType<
    DbAiAgentMemory,
    Omit<
        DbAiAgentMemory,
        | keyof AiAgentMemoryJsonbWrite
        | 'ai_agent_memory_uuid'
        | 'status'
        | 'retired_reason'
        | 'superseded_by_uuid'
        | 'cited_count'
        | 'last_cited_at'
        | 'pulled_count'
        | 'last_pulled_at'
        | 'created_at'
        | 'updated_at'
    > &
        AiAgentMemoryJsonbWrite &
        Partial<
            Pick<
                DbAiAgentMemory,
                | 'status'
                | 'retired_reason'
                | 'superseded_by_uuid'
                | 'cited_count'
                | 'last_cited_at'
                | 'pulled_count'
                | 'last_pulled_at'
            >
        >,
    Partial<
        Omit<
            DbAiAgentMemory,
            | keyof AiAgentMemoryJsonbWrite
            | 'ai_agent_memory_uuid'
            | 'created_at'
            | 'updated_at'
        > &
            AiAgentMemoryJsonbWrite
    > & { updated_at?: Knex.Raw }
>;
