import { useState } from "react";
import { useLocation, useSearch } from "wouter";
import { ApiError, del, qs } from "../api";
import { Avatar, Empty, ErrorBox, Loading, Pagination, useConfirm, useToast } from "../components/ui";
import { fmtDateTime } from "../format";
import type { AdminComment, AdminPost, AdminUser, Page } from "../types";
import { useApi, useDebounced } from "../useApi";

const LIMIT = 10;

export function PostsPage() {
  const search = useSearch();
  const [, navigate] = useLocation();
  const authorId = new URLSearchParams(search).get("authorId") ?? undefined;
  const [offset, setOffset] = useState(0);
  const { data, error, loading, reload } = useApi<Page<AdminPost>>(`/admin/posts${qs({ authorId, limit: LIMIT, offset })}`);
  const author = useApi<AdminUser>(authorId ? `/admin/users/${authorId}` : null);

  const setAuthor = (id: string | null) => {
    setOffset(0);
    navigate(id ? `/posts?authorId=${id}` : "/posts");
  };

  return (
    <>
      <div className="page-head">
        <h1>Bài viết</h1>
      </div>
      <div className="toolbar">
        {authorId ? (
          <span className="filter-chip">
            Tác giả: <b>{author.data ? author.data.displayName || author.data.email : "..."}</b>
            <button className="chip-x" onClick={() => setAuthor(null)} aria-label="Bỏ lọc">
              ×
            </button>
          </span>
        ) : (
          <AuthorPicker onPick={setAuthor} />
        )}
      </div>

      {error ? (
        <ErrorBox message={error} onRetry={reload} />
      ) : !data ? (
        <Loading />
      ) : data.items.length === 0 ? (
        <Empty text="Không có bài viết" />
      ) : (
        <div className={loading ? "post-list loading" : "post-list"}>
          {data.items.map((p) => (
            <PostCard key={p.id} post={p} onDeleted={reload} onFilterAuthor={() => setAuthor(p.author.id)} />
          ))}
          <Pagination offset={offset} limit={LIMIT} total={data.total} onChange={setOffset} />
        </div>
      )}
    </>
  );
}

/** Ô tìm tác giả: gõ tên / email, chọn từ gợi ý để lọc bài. */
function AuthorPicker({ onPick }: { onPick: (id: string) => void }) {
  const [q, setQ] = useState("");
  const term = useDebounced(q.trim());
  const { data } = useApi<Page<AdminUser>>(term ? `/admin/users${qs({ q: term, limit: 6 })}` : null);
  return (
    <div className="picker">
      <input type="search" placeholder="Lọc theo tác giả: gõ tên hoặc email" value={q} onChange={(e) => setQ(e.target.value)} />
      {term && data && (
        <ul className="picker-list">
          {data.items.length === 0 && <li className="muted">Không tìm thấy</li>}
          {data.items.map((u) => (
            <li key={u.id}>
              <button onClick={() => onPick(u.id)}>
                <Avatar user={u} size={24} /> {u.displayName || "(chưa có tên)"} <small className="muted">{u.email}</small>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function PostCard({ post, onDeleted, onFilterAuthor }: { post: AdminPost; onDeleted: () => void; onFilterAuthor: () => void }) {
  const [showComments, setShowComments] = useState(false);
  const [commentCount, setCommentCount] = useState(post.commentCount);
  const confirm = useConfirm();
  const toast = useToast();

  async function remove() {
    const ok = await confirm({
      title: "Xóa bài viết",
      message: "Xóa bài này cùng toàn bộ ảnh, bình luận và cảm xúc? Không thể hoàn tác.",
      confirmText: "Xóa bài",
      danger: true,
    });
    if (!ok) return;
    try {
      await del(`/admin/posts/${post.id}`);
      toast("ok", "Đã xóa bài viết");
      onDeleted();
    } catch (err) {
      toast("error", err instanceof ApiError ? err.message : "Có lỗi xảy ra");
    }
  }

  return (
    <article className="card post">
      <header className="post-head">
        <button className="link user-cell" onClick={onFilterAuthor} title="Lọc bài của người này">
          <Avatar user={post.author} />
          <div>
            <div className="strong">{post.author.displayName || post.author.email}</div>
            <small className="muted">{fmtDateTime(post.createdAt)}</small>
          </div>
        </button>
        <button className="btn btn-sm btn-danger" onClick={() => void remove()}>
          Xóa bài
        </button>
      </header>
      {post.content && <p className="post-content">{post.content}</p>}
      {post.images.length > 0 && (
        <div className="photos">
          {post.images.map((img) => (
            <a key={img.id} href={img.url} target="_blank" rel="noreferrer">
              <img src={img.url} alt="" loading="lazy" />
            </a>
          ))}
        </div>
      )}
      <footer className="post-foot">
        <span>❤ {post.reactionCount} cảm xúc</span>
        <button className="link" onClick={() => setShowComments((s) => !s)}>
          💬 {commentCount} bình luận {showComments ? "▲" : "▼"}
        </button>
      </footer>
      {showComments && <Comments postId={post.id} onCountChange={setCommentCount} />}
    </article>
  );
}

function Comments({ postId, onCountChange }: { postId: string; onCountChange: (n: number) => void }) {
  const { data, error, loading, reload } = useApi<Page<AdminComment>>(`/admin/posts/${postId}/comments?limit=100`);
  const confirm = useConfirm();
  const toast = useToast();

  async function remove(c: AdminComment) {
    const ok = await confirm({
      title: "Xóa bình luận",
      message: (
        <>
          Xóa bình luận của <b>{c.author.displayName || c.author.email}</b>: “{c.content}”?
        </>
      ),
      confirmText: "Xóa",
      danger: true,
    });
    if (!ok) return;
    try {
      await del(`/admin/comments/${c.id}`);
      toast("ok", "Đã xóa bình luận");
      if (data) onCountChange(data.total - 1);
      reload();
    } catch (err) {
      toast("error", err instanceof ApiError ? err.message : "Có lỗi xảy ra");
    }
  }

  if (error) return <ErrorBox message={error} onRetry={reload} />;
  if (!data || loading) return <Loading text="Đang tải bình luận..." />;
  if (data.items.length === 0) return <Empty text="Chưa có bình luận" />;
  return (
    <ul className="comments">
      {data.items.map((c) => (
        <li key={c.id}>
          <Avatar user={c.author} size={28} />
          <div className="comment-body">
            <div>
              <b>{c.author.displayName || c.author.email}</b> <small className="muted">{fmtDateTime(c.createdAt)}</small>
            </div>
            <div>{c.content}</div>
          </div>
          <button className="btn btn-sm btn-danger" onClick={() => void remove(c)}>
            Xóa
          </button>
        </li>
      ))}
    </ul>
  );
}
