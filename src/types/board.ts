export interface PollOption {
  id: number;
  label: string;
  vote_count: number;
  i_voted: number;
  voters?: { id: number; name: string }[];
}

export interface PostComment {
  id: number;
  author_name: string;
  content: string;
  created_at: string;
  person_id: number;
  // D3: parent_id = Antwort auf einen Top-Level-Kommentar (1 Ebene).
  parent_id: number | null;
}

export interface BoardPost {
  id: number;
  type: 'info' | 'poll';
  title: string;
  content?: string;
  author_name: string;
  author_person_id: number | null;
  created_at: string;
  options?: PollOption[];
  reactions: Record<string, number>;
  my_reaction: 'like' | 'dislike' | 'heart' | 'fire' | null;
  comments: PostComment[];
  is_pinned?: number | boolean;
  category?: string | null;
}

export interface GearItem {
  id: number;
  type: 'offer' | 'request';
  title: string;
  description: string;
  author_name: string;
  author_person_id: number;
  created_at: string;
}

export interface BoardCategory {
  key: string;
  label: string;
  colorClass?: string;
}
