import type { Post } from "../../generated/prisma/client.js";
import { deleteImage, uploadImage } from "../../lib/cloudinary.js";
import { HttpError } from "../../lib/http-error.js";
import { prisma } from "../../lib/prisma.js";
import { chatPartnerIds, isBlockedEither } from "../../lib/relationship.js";
import { displayNameOf, notify } from "../notifications/notifications.service.js";
import { loadCards } from "../users/user-card.js";
import { MAX_POST_IMAGES, REACTION_TYPES, type PostItem, type ReactionType } from "./posts.schemas.js";

const POST_NOT_FOUND = () => new HttpError(404, "POST_NOT_FOUND", "Không tìm thấy bài viết");
const FORBIDDEN = () => new HttpError(403, "FORBIDDEN", "Bạn không có quyền làm việc này");

type PostRow = Post & { images: { id: string; url: string; position: number }[] };
const include = { images: { orderBy: { position: "asc" as const }, select: { id: true, url: true, position: true } } };

/** Bài viết tôi được xem: tồn tại và không có chặn với tác giả. */
async function getVisiblePost(viewerId: string, postId: string): Promise<PostRow> {
  const post = await prisma.post.findUnique({ where: { id: postId }, include });
  if (!post || (await isBlockedEither(viewerId, post.authorId))) throw POST_NOT_FOUND();
  return post;
}

const emptyCounts = () => Object.fromEntries(REACTION_TYPES.map((t) => [t, 0])) as Record<ReactionType, number>;

/** Ghép thẻ tác giả, số cảm xúc theo loại, cảm xúc của tôi, số bình luận cho cả trang (4 truy vấn, không phải 4×N). */
async function buildItems(viewerId: string, posts: PostRow[]): Promise<PostItem[]> {
  if (posts.length === 0) return [];
  const ids = posts.map((p) => p.id);
  const [cards, reactions, mine, comments] = await Promise.all([
    loadCards(viewerId, [...new Set(posts.map((p) => p.authorId))]),
    prisma.reaction.groupBy({ by: ["postId", "type"], where: { postId: { in: ids } }, _count: { _all: true } }),
    prisma.reaction.findMany({ where: { postId: { in: ids }, userId: viewerId }, select: { postId: true, type: true } }),
    prisma.comment.groupBy({ by: ["postId"], where: { postId: { in: ids } }, _count: { _all: true } }),
  ]);
  const countsByPost = new Map<string, Record<ReactionType, number>>();
  for (const r of reactions) {
    const counts = countsByPost.get(r.postId) ?? emptyCounts();
    counts[r.type] = r._count._all;
    countsByPost.set(r.postId, counts);
  }
  const myByPost = new Map(mine.map((r) => [r.postId, r.type]));
  const commentsByPost = new Map(comments.map((c) => [c.postId, c._count._all]));

  return posts.flatMap((p) => {
    const author = cards.get(p.authorId);
    if (!author) return [];
    const counts = countsByPost.get(p.id) ?? emptyCounts();
    return [
      {
        id: p.id,
        author,
        content: p.content,
        images: p.images,
        reactions: counts,
        reactionCount: Object.values(counts).reduce((a, b) => a + b, 0),
        myReaction: myByPost.get(p.id) ?? null,
        commentCount: commentsByPost.get(p.id) ?? 0,
        createdAt: p.createdAt.toISOString(),
      },
    ];
  });
}

export async function getPost(viewerId: string, postId: string) {
  const post = await getVisiblePost(viewerId, postId);
  return (await buildItems(viewerId, [post]))[0]!;
}

/** Đăng bài: chữ và/hoặc tối đa 4 ảnh (tải lên Cloudinary thư mục cupid/posts/<userId>). */
export async function createPost(userId: string, content: string | undefined, files: Express.Multer.File[]) {
  const text = content?.trim() || null;
  if (!text && files.length === 0) throw new HttpError(400, "EMPTY_POST", "Bài viết cần có chữ hoặc ít nhất 1 ảnh");
  if (files.length > MAX_POST_IMAGES) throw new HttpError(400, "TOO_MANY_FILES", `Tối đa ${MAX_POST_IMAGES} ảnh`);

  // Tải ảnh song song; một ảnh lỗi thì xóa các ảnh đã lên để không rác Cloudinary.
  const uploaded = await Promise.allSettled(files.map((f) => uploadImage(f.buffer, `cupid/posts/${userId}`)));
  const failed = uploaded.find((u) => u.status === "rejected");
  if (failed) {
    for (const u of uploaded) if (u.status === "fulfilled") void deleteImage(u.value.public_id);
    throw failed.reason;
  }
  const images = uploaded.map((u, position) => {
    const r = (u as PromiseFulfilledResult<Awaited<ReturnType<typeof uploadImage>>>).value;
    return { url: r.secure_url, publicId: r.public_id, position };
  });

  const post = await prisma.post.create({ data: { authorId: userId, content: text, images: { create: images } }, include });
  return (await buildItems(userId, [post]))[0]!;
}

/** Trang bài viết theo con trỏ (createdAt, id), mới nhất trước. */
async function pagePosts(viewerId: string, authorIds: string[], before: string | undefined, limit: number) {
  const cursor = before ? await prisma.post.findUnique({ where: { id: before }, select: { id: true, createdAt: true } }) : null;
  if (before && !cursor) throw new HttpError(400, "INVALID_CURSOR", "before không phải id bài viết");
  const rows = await prisma.post.findMany({
    where: {
      authorId: { in: authorIds },
      ...(cursor && { OR: [{ createdAt: { lt: cursor.createdAt } }, { createdAt: cursor.createdAt, id: { lt: cursor.id } }] }),
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: limit + 1,
    include,
  });
  const page = rows.slice(0, limit);
  const hasMore = rows.length > limit;
  return { items: await buildItems(viewerId, page), hasMore, nextCursor: hasMore ? page[page.length - 1]!.id : null };
}

/** Bảng tin: bài của tôi + bạn bè + người đang match (không có chặn). Phạm vi mặc định, chốt 13/11/2026. */
export async function listFeed(viewerId: string, before: string | undefined, limit: number) {
  const partners = await chatPartnerIds(viewerId);
  return pagePosts(viewerId, [viewerId, ...partners], before, limit);
}

export async function listUserPosts(viewerId: string, authorId: string, before: string | undefined, limit: number) {
  const exists = await prisma.user.findUnique({ where: { id: authorId }, select: { id: true } });
  if (!exists || (await isBlockedEither(viewerId, authorId))) throw new HttpError(404, "USER_NOT_FOUND", "Không tìm thấy người dùng");
  return pagePosts(viewerId, [authorId], before, limit);
}

/** Xóa bài: chỉ tác giả. Xóa ảnh trên Cloudinary sau khi xóa DB (không chờ). */
export async function deletePost(userId: string, postId: string) {
  await removePost(postId, (post) => {
    if (post.authorId !== userId) throw FORBIDDEN();
  });
}

/**
 * Xóa bài (cascade: ảnh, bình luận, cảm xúc) rồi xóa ảnh trên Cloudinary (không chờ).
 * Dùng chung cho tác giả (DELETE /posts/:id) và admin (DELETE /admin/posts/:id); `check` để kiểm tra quyền trước khi xóa.
 */
export async function removePost(postId: string, check?: (post: { authorId: string }) => void) {
  const post = await prisma.post.findUnique({ where: { id: postId }, include: { images: { select: { publicId: true } } } });
  if (!post) throw POST_NOT_FOUND();
  check?.(post);
  await prisma.post.delete({ where: { id: postId } });
  for (const img of post.images) void deleteImage(img.publicId);
}

// ── Bình luận ──

async function toCommentItems(viewerId: string, rows: { id: string; postId: string; authorId: string; content: string; createdAt: Date }[]) {
  const cards = await loadCards(viewerId, [...new Set(rows.map((c) => c.authorId))]);
  return rows.flatMap((c) => {
    const author = cards.get(c.authorId);
    return author ? [{ id: c.id, postId: c.postId, author, content: c.content, createdAt: c.createdAt.toISOString() }] : [];
  });
}

export async function listComments(viewerId: string, postId: string, limit: number, offset: number) {
  await getVisiblePost(viewerId, postId);
  const rows = await prisma.comment.findMany({
    where: { postId },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    take: limit + 1,
    skip: offset,
  });
  return { items: await toCommentItems(viewerId, rows.slice(0, limit)), hasMore: rows.length > limit };
}

export async function addComment(userId: string, postId: string, content: string) {
  const post = await getVisiblePost(userId, postId);
  const comment = await prisma.comment.create({ data: { postId, authorId: userId, content } });
  await notify({
    userId: post.authorId,
    actorId: userId,
    type: "POST_COMMENT",
    data: { postId, commentId: comment.id },
    push: { title: "Bình luận mới", body: `${await displayNameOf(userId)} đã bình luận bài viết của bạn` },
  });
  return (await toCommentItems(userId, [comment]))[0]!;
}

/** Xóa bình luận: tác giả bình luận hoặc chủ bài viết. */
export async function deleteComment(userId: string, commentId: string) {
  const comment = await prisma.comment.findUnique({ where: { id: commentId }, include: { post: { select: { authorId: true } } } });
  if (!comment) throw new HttpError(404, "COMMENT_NOT_FOUND", "Không tìm thấy bình luận");
  if (comment.authorId !== userId && comment.post.authorId !== userId) throw FORBIDDEN();
  await prisma.comment.delete({ where: { id: commentId } });
}

// ── Cảm xúc ──

async function reactionSummary(viewerId: string, postId: string) {
  const [grouped, mine] = await Promise.all([
    prisma.reaction.groupBy({ by: ["type"], where: { postId }, _count: { _all: true } }),
    prisma.reaction.findUnique({ where: { postId_userId: { postId, userId: viewerId } }, select: { type: true } }),
  ]);
  const reactions = emptyCounts();
  for (const g of grouped) reactions[g.type] = g._count._all;
  return { reactions, reactionCount: grouped.reduce((n, g) => n + g._count._all, 0), myReaction: mine?.type ?? null };
}

/** Thả / đổi cảm xúc (mỗi người 1 cảm xúc / bài, khóa chính (postId, userId)). Chỉ báo tác giả lần thả đầu. */
export async function setReaction(userId: string, postId: string, type: ReactionType) {
  const post = await getVisiblePost(userId, postId);
  const before = await prisma.reaction.findUnique({ where: { postId_userId: { postId, userId } }, select: { type: true } });
  await prisma.reaction.upsert({
    where: { postId_userId: { postId, userId } },
    update: { type },
    create: { postId, userId, type },
  });
  if (!before) {
    await notify({
      userId: post.authorId,
      actorId: userId,
      type: "POST_REACTION",
      data: { postId, reaction: type },
      push: { title: "Cảm xúc mới", body: `${await displayNameOf(userId)} đã thả cảm xúc cho bài viết của bạn` },
    });
  }
  return reactionSummary(userId, postId);
}

export async function removeReaction(userId: string, postId: string) {
  await getVisiblePost(userId, postId);
  await prisma.reaction.deleteMany({ where: { postId, userId } });
  return reactionSummary(userId, postId);
}
