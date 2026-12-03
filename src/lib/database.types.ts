// Types écrits à la main pour le MVP. À régénérer plus tard avec :
//   npx supabase gen types typescript --project-id <id> > src/lib/database.types.ts

export type ProjectRole = 'owner' | 'admin' | 'member' | 'viewer'
export type InvitationStatus = 'pending' | 'accepted' | 'declined' | 'cancelled'
export type TaskKind = 'task' | 'phase' | 'milestone'

type Table<Row, Insert, Update = Partial<Insert>> = {
  Row: Row
  Insert: Insert
  Update: Update
  Relationships: []
}

export type Profile = {
  id: string
  pseudo: string
  avatar_url: string | null
  color: string
  created_at: string
}

export type Project = {
  id: string
  name: string
  description: string
  start_date: string | null
  end_date: string | null
  owner_id: string
  archived: boolean
  created_at: string
}

export type ProjectMember = {
  project_id: string
  user_id: string
  role: ProjectRole
  joined_at: string
}

export type Invitation = {
  id: string
  project_id: string
  email: string
  role: ProjectRole
  token: string
  status: InvitationStatus
  invited_by: string | null
  expires_at: string
  created_at: string
}

export type InviteLink = {
  id: string
  project_id: string
  role: ProjectRole
  token: string
  expires_at: string
  created_by: string | null
  revoked: boolean
  created_at: string
}

export type Task = {
  id: string
  project_id: string
  parent_id: string | null
  kind: TaskKind
  title: string
  start_date: string
  end_date: string
  progress: number
  assignee_id: string | null
  estimated_hours: number | null
  sort_order: number
  planned_start: string | null
  planned_end: string | null
  created_by: string | null
  updated_by: string | null
  created_at: string
  updated_at: string
}

export type TaskDependency = {
  project_id: string
  source_id: string
  target_id: string
  type: 'finish_to_start'
}

export type Comment = {
  id: string
  project_id: string
  task_id: string
  author_id: string | null
  body: string
  mentions: string[]
  created_at: string
}

export type NotificationType = 'mention' | 'comment'

export type NotificationPayload = {
  project_id?: string
  project_name?: string
  task_id?: string
  task_title?: string
  comment_id?: string
  author_id?: string
  author_name?: string
  excerpt?: string
}

export type AppNotification = {
  id: string
  recipient_id: string
  type: NotificationType | string
  link: string | null
  payload: NotificationPayload
  read: boolean
  created_at: string
}

export type Database = {
  public: {
    Tables: {
      profiles: Table<Profile, Pick<Profile, 'id' | 'pseudo'> & Partial<Profile>, Partial<Pick<Profile, 'pseudo' | 'avatar_url' | 'color'>>>
      projects: Table<
        Project,
        Pick<Project, 'name' | 'owner_id'> & Partial<Omit<Project, 'id' | 'created_at'>>,
        Partial<Pick<Project, 'name' | 'description' | 'start_date' | 'end_date' | 'archived'>>
      >
      project_members: Table<ProjectMember, ProjectMember, Partial<Pick<ProjectMember, 'role'>>>
      invitations: Table<
        Invitation,
        Pick<Invitation, 'project_id' | 'email' | 'role' | 'invited_by'>,
        Partial<Pick<Invitation, 'status'>>
      >
      invite_links: Table<
        InviteLink,
        Pick<InviteLink, 'project_id' | 'role' | 'expires_at' | 'created_by'>,
        Partial<Pick<InviteLink, 'revoked'>>
      >
      tasks: Table<
        Task,
        Pick<Task, 'project_id' | 'title' | 'start_date' | 'end_date'> & Partial<Task>
      >
      task_dependencies: Table<TaskDependency, Omit<TaskDependency, 'type'> & Partial<Pick<TaskDependency, 'type'>>, never>
      comments: Table<Comment, Pick<Comment, 'project_id' | 'task_id' | 'author_id' | 'body'> & Partial<Pick<Comment, 'mentions'>>, never>
      notifications: Table<AppNotification, never, Partial<Pick<AppNotification, 'read'>>>
    }
    Views: Record<string, never>
    Functions: {
      accept_invitation: { Args: { p_token: string }; Returns: string }
      decline_invitation: { Args: { p_invitation: string }; Returns: undefined }
      transfer_ownership: { Args: { p_project: string; p_new_owner: string }; Returns: undefined }
      delete_my_account: { Args: Record<string, never>; Returns: undefined }
      my_pending_invitations: {
        Args: Record<string, never>
        Returns: {
          id: string
          token: string
          role: ProjectRole
          project_name: string
          invited_by_pseudo: string | null
          expires_at: string
        }[]
      }
      invite_link_preview: {
        Args: { p_token: string }
        Returns: { project_name: string; role: ProjectRole; valid: boolean }[]
      }
      create_demo_workspace: {
        Args: Record<string, never>
        Returns: string
      }
      join_by_link: { Args: { p_token: string }; Returns: string }
      rebaseline_project: { Args: { p_project: string }; Returns: number }
      invitation_preview: {
        Args: { p_token: string }
        Returns: {
          project_name: string
          invited_by_pseudo: string | null
          role: ProjectRole
          email: string
          valid: boolean
        }[]
      }
    }
    Enums: {
      project_role: ProjectRole
      invitation_status: InvitationStatus
      task_kind: TaskKind
    }
    CompositeTypes: Record<string, never>
  }
}
