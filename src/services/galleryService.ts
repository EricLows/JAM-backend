import { Photo } from "@/types/photo";
import { deleteFile, getFileUrl } from "@/lib/storage";
import { createDb } from "../db/db";
import { EmptyFilter, eq } from "drizzle-orm";
import { photoTable, tagToPhoto, tagToVideo, videoTable } from "../db/schema";

const GalleryService = {
  /*
   * Busca as fotos da galeria
   */
  async getGallery(
    search?: string,
    page: number = 1,
    pageSize: number = 50,
  ): Promise<Photo[]> {
    const [db, client] = createDb(process.env.DB_CONNECTION, true);
    const gallery = await db.query.photoTable
      .findMany({
        columns: {
          id: true,
          link: true,
          name: true,
          date: true,
        },
        with: {
          tags: true,
        },
        where: {
          name: search?.length
            ? {
                ilike: `%${search}%`,
              }
            : EmptyFilter,
        },
        /*
        limit: pageSize,
        offset: (page - 1) * pageSize,
        */
        orderBy: {
          date: "desc",
        },
      })
      .prepare("get_gallerys")
      .execute();

    await client.close();
    if (gallery.length === 0) {
      return [];
    }

    return gallery.map(
      (photo): Photo => ({
        id: photo.id,
        link: getFileUrl(photo.link),
        name: photo.name,
        date: photo.date ?? new Date(),
        tags: photo.tags,
      }),
    );
  },

  /*
   * Delete uma foto
   */
  async deletePhoto(id: number): Promise<boolean> {
    try {
      const [db, client] = createDb(process.env.DB_CONNECTION, true);
      const photo = await db.query.photoTable
        .findFirst({
          columns: {
            id: true,
            link: true,
          },
          with: {
            tags: true,
          },
          where: {
            id,
          },
        })
        .prepare("get_photo_for_delete")
        .execute();

      if (!photo) {
        return false;
      }

      await deleteFile(photo.link);

      await db.transaction(async (tx) => {
        await tx.delete(tagToPhoto).where(eq(tagToPhoto.photoId, id));
        await tx.delete(photoTable).where(eq(photoTable.id, id));
      });

      await client.close();
      return true;
    } catch (e) {
      throw e;
    }
  },

  /*
   * Delete um video
   */
  async deleteVideo(id: number): Promise<boolean> {
    try {
      const [db, client] = createDb(process.env.DB_CONNECTION, true);
      const video = await db.query.videoTable
        .findFirst({
          columns: {
            id: true,
            link: true,
          },
          with: {
            tags: true,
          },
          where: {
            id,
          },
        })
        .prepare("get_video_for_delete")
        .execute();

      if (!video) {
        return false;
      }

      await deleteFile(video.link);

      await db.transaction(async (tx) => {
        await tx.delete(tagToVideo).where(eq(tagToVideo.videoId, id));
        await tx.delete(videoTable).where(eq(videoTable.id, id));
      });

      await client.close();
      return true;
    } catch (e) {
      throw e;
    }
  },
};

export { GalleryService };
