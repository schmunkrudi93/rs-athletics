/**
 * Handgepflegte Typen für die Supabase-Tabellen.
 * Passend zur Migration in /supabase/schema.sql.
 *
 * Hinweis: Wer mag, kann diese Datei später per
 *   npx supabase gen types typescript --project-id <id> > lib/database.types.ts
 * automatisch generieren lassen.
 */

export type Database = {
  public: {
    Tables: {
      athletes: {
        Row: {
          id: string;
          code: string;
          full_name: string;
          position: string | null;
          sport: string | null;
          birth_date: string | null;
          notes: string | null;
          is_active: boolean;
          health_enabled: boolean;
          height_cm: number | null;
          sex: 'm' | 'f' | null;
          load_enabled: boolean;
          created_at: string;
        };
        Insert: {
          id?: string;
          code: string;
          full_name: string;
          position?: string | null;
          sport?: string | null;
          birth_date?: string | null;
          notes?: string | null;
          is_active?: boolean;
          health_enabled?: boolean;
          height_cm?: number | null;
          sex?: 'm' | 'f' | null;
          load_enabled?: boolean;
          created_at?: string;
        };
        Update: Partial<Database['public']['Tables']['athletes']['Insert']>;
        Relationships: [];
      };
      metrics: {
        Row: {
          id: string;
          key: string;
          label: string;
          category: string;
          unit: string;
          higher_is_better: boolean;
          sort_order: number;
          is_custom: boolean;
          is_active: boolean;
          created_by: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          key: string;
          label: string;
          category: string;
          unit: string;
          higher_is_better: boolean;
          sort_order?: number;
          is_custom?: boolean;
          is_active?: boolean;
          created_by?: string | null;
          created_at?: string;
        };
        Update: Partial<Database['public']['Tables']['metrics']['Insert']>;
        Relationships: [];
      };
      measurements: {
        Row: {
          id: string;
          athlete_id: string;
          metric_id: string;
          value: number;
          reps: number | null;
          weight: number | null;
          /** Seite bei Richtungswechsel-Tests; null = ohne Seite. */
          side: 'left' | 'right' | null;
          /** Gemeinsame ID aller Split-Zeiten eines Sprintlaufs; null = Einzelwert. */
          run_id: string | null;
          tested_at: string;
          entered_by: string;
          note: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          athlete_id: string;
          metric_id: string;
          value: number;
          reps?: number | null;
          weight?: number | null;
          side?: 'left' | 'right' | null;
          run_id?: string | null;
          tested_at?: string;
          entered_by?: string;
          note?: string | null;
          created_at?: string;
        };
        Update: Partial<Database['public']['Tables']['measurements']['Insert']>;
        Relationships: [];
      };
      load_sessions: {
        Row: {
          id: string;
          athlete_id: string;
          session_date: string;
          session_type: LoadSessionType;
          duration_min: number | null;
          rpe: number | null;
          distance_km: number | null;
          hsr_m: number | null;
          high_int_m: number | null;
          dist_per_min: number | null;
          max_speed_kmh: number | null;
          sprints: number | null;
          accels: number | null;
          decels: number | null;
          source: 'manual' | 'screenshot';
          entered_by: string;
          note: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          athlete_id: string;
          session_date?: string;
          session_type: LoadSessionType;
          duration_min?: number | null;
          rpe?: number | null;
          distance_km?: number | null;
          hsr_m?: number | null;
          high_int_m?: number | null;
          dist_per_min?: number | null;
          max_speed_kmh?: number | null;
          sprints?: number | null;
          accels?: number | null;
          decels?: number | null;
          source?: 'manual' | 'screenshot';
          entered_by?: string;
          note?: string | null;
          created_at?: string;
        };
        Update: Partial<Database['public']['Tables']['load_sessions']['Insert']>;
        Relationships: [];
      };
      push_subscriptions: {
        Row: {
          id: string;
          user_id: string;
          endpoint: string;
          p256dh: string;
          auth: string;
          user_agent: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          user_id: string;
          endpoint: string;
          p256dh: string;
          auth: string;
          user_agent?: string | null;
          created_at?: string;
        };
        Update: Partial<Database['public']['Tables']['push_subscriptions']['Insert']>;
        Relationships: [];
      };
      profiles: {
        Row: {
          user_id: string;
          athlete_id: string | null;
          role: string;
          created_at: string;
        };
        Insert: {
          user_id: string;
          athlete_id?: string | null;
          role: string;
          created_at?: string;
        };
        Update: Partial<Database['public']['Tables']['profiles']['Insert']>;
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: {
      is_coach: {
        Args: Record<string, never>;
        Returns: boolean;
      };
      current_athlete_id: {
        Args: Record<string, never>;
        Returns: string | null;
      };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};

/** Art einer Load-Einheit (siehe schema.sql v7). */
export type LoadSessionType = 'run' | 'intervals' | 'sprint_field' | 'sprint_indoor' | 'team';

// Bequeme Aliase
export type LoadSessionRow = Database['public']['Tables']['load_sessions']['Row'];
export type AthleteRow = Database['public']['Tables']['athletes']['Row'];
export type MetricRow = Database['public']['Tables']['metrics']['Row'];
export type MeasurementRow = Database['public']['Tables']['measurements']['Row'];
export type ProfileRow = Database['public']['Tables']['profiles']['Row'];
