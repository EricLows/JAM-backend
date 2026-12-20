import {
  meetingTable,
  photoTable,
  tagToMeeting,
  tagToPhoto,
  tagToVideo,
  videoTable,
} from "@/db/schema";
import { Meeting, MeetingSimple } from "@/types/meeting";
import { deleteFile, FileStorage, getFileUrl, uploadFile } from "@/lib/storage";
import { createDb } from "../db/db";
import { EmptyFilter, eq } from "drizzle-orm";
import { JamLog } from "../lib/error";
import { GalleryService } from "./galleryService";

const MeetingService = {
  /*
   * Registra um meeting
   */
  async postMeeting({
    date,
    description,
    responsible,
    title,
    pdf,
    coverPhoto,
    photos,
    videos,
    tags,
  }: {
    date: Date;
    description: string;
    responsible: string;
    title: string;
    pdf: File | undefined;
    coverPhoto: File;
    photos: File[];
    videos: File[];
    tags: number[];
  }): Promise<number> {
    const filesKeys: string[] = [];

    try {
      let pdfStorage: FileStorage | undefined;
      const photosStorage: FileStorage[] = [];
      const videosStorage: FileStorage[] = [];

      JamLog("Subindo imagem 'coverPhoto'");

      const coverPhotoStorage: FileStorage = await uploadFile(
        "meeting-cover-photo",
        coverPhoto,
        `${title}.jpg`,
      );
      filesKeys.push(coverPhotoStorage.key);

      JamLog("'coverPhoto' postada");

      if (pdf) {
        JamLog("Subindo arquivo 'pdf'");
        pdfStorage = await uploadFile("meeting-files", pdf, `${title}.pdf`);
        filesKeys.push(pdfStorage.key);
        JamLog("'pdf' postado");
      }

      JamLog("Subindo fotos'");
      for (const [index, photo] of photos.entries()) {
        const photoStorage = await uploadFile(
          "gallery",
          photo,
          `${title} - foto ${index}.jpg`,
        );
        photosStorage.push(photoStorage);
        filesKeys.push(photoStorage.key);
      }
      JamLog("Fotos postadas");

      JamLog("Subindo videos'");
      for (const [index, photo] of videos.entries()) {
        const videoStorage = await uploadFile(
          "videos",
          photo,
          `${title} - video ${index}.webm`,
        );
        videosStorage.push(videoStorage);
        filesKeys.push(videoStorage.key);
      }
      JamLog("Videos postados");

      const [db, client] = createDb(process.env.DB_CONNECTION, true);
      const result = await db.transaction(async (tx) => {
        JamLog("Criando encontro no banco de dados");

        const [meeting] = await tx
          .insert(meetingTable)
          .values({
            date,
            description,
            responsible,
            title,
            coverPhoto: coverPhotoStorage.key,
            pdf: pdfStorage?.key,
          })
          .returning()
          .prepare("create_meeting")
          .execute();

        JamLog("Encontro criado");

        if (tags.length > 0) {
          JamLog("Criando tags");

          await tx
            .insert(tagToMeeting)
            .values(
              tags.map((tag) => ({
                meetingId: meeting.id,
                tagId: tag,
              })),
            )
            .prepare("set_meeting_tags")
            .execute();

          JamLog("Tags criadas");
        }

        if (photosStorage.length > 0) {
          JamLog("Inserindo fotos no banco de dados");

          const photosIds = await tx
            .insert(photoTable)
            .values(
              photosStorage.map((photo) => ({
                meetingId: meeting.id,
                name: photo.fileName,
                date,
                link: photo.key,
              })),
            )
            .returning({ id: photoTable.id })
            .prepare("create_meeting_photos")
            .execute();
          console.log("Temos isso aqui de Photos IDs");
          console.dir(photosIds);
          if (tags.length > 0) {
            JamLog("Criando tags de fotos");
            const photoTags: {
              photoId: number;
              tagId: number;
            }[] = [];

            for (const photo of photosIds) {
              for (const tag of tags) {
                photoTags.push({
                  photoId: photo.id,
                  tagId: tag,
                });
              }
            }

            await tx
              .insert(tagToPhoto)
              .values(photoTags)
              .prepare("create_meeting_photos_tags")
              .execute();
            JamLog("Tags criadas");
          }
          JamLog("Fotos inseridas");
        }

        if (videosStorage.length > 0) {
          JamLog("Inserindo vídeos no banco de dados");

          const videosIds: { id: number }[] = await tx
            .insert(videoTable)
            .values(
              videosStorage.map((video) => ({
                meetingId: meeting.id,
                name: video.fileName,
                date,
                link: video.key,
              })),
            )
            .returning({ id: videoTable.id })
            .prepare("create_meeting_videos")
            .execute();
          if (tags.length > 0) {
            JamLog("Criando tags de fotos");
            const videoTags: {
              videoId: number;
              tagId: number;
            }[] = [];

            for (const video of videosIds) {
              for (const tag of tags) {
                videoTags.push({
                  videoId: video.id,
                  tagId: tag,
                });
              }
            }

            await tx
              .insert(tagToVideo)
              .values(videoTags)
              .prepare("create_meeting_videos_tags")
              .execute();
            JamLog("Tags criadas");
          }

          JamLog("Vídeos inseridos");
        }

        return meeting;
      });

      JamLog("Encerrando função");

      await client.close();
      return result.id;
    } catch (e) {
      for (const key of filesKeys) {
        await deleteFile(key);
      }
      throw e;
    }
  },

  /*
   * Busca os meetings registrados
   */
  async getMeetings(
    search?: string,
    minDate?: Date,
    maxDate?: Date,
    tags?: number[],
    page: number = 1,
    pageSize: number = 50,
  ): Promise<MeetingSimple[]> {
    const [db, client] = createDb(process.env.DB_CONNECTION, true);
    console.log("DB conectado!");
    const meetings = await db.query.meetingTable
      .findMany({
        columns: {
          id: true,
          title: true,
          description: true,
          date: true,
          coverPhoto: true,
          likes: true,
          pdf: true,
          responsible: true,
        },
        with: {
          photos: {
            columns: {
              id: true,
            },
            with: {
              tags: true,
            },
          },
          videos: {
            columns: {
              id: true,
            },
            with: {
              tags: true,
            },
          },
          tags: true,
        },
        where: {
          OR: search?.length
            ? [
                {
                  title: {
                    ilike: `%${search}%`,
                  },
                },
                {
                  responsible: {
                    ilike: `%${search}%`,
                  },
                },
              ]
            : EmptyFilter,
          date: {
            gte: minDate ? minDate : EmptyFilter,
            lte: maxDate ? maxDate : EmptyFilter,
          },
          tags: tags?.length
            ? {
                id: {
                  in: tags,
                },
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
      .prepare("get_meetings")
      .execute();

    await client.close();
    if (meetings.length === 0) {
      return [];
    }

    return meetings.map(
      (meeting): MeetingSimple => ({
        id: meeting.id,
        title: meeting.title,
        description: meeting.description,
        responsible: meeting.responsible,
        coverPhoto: getFileUrl(meeting.coverPhoto),
        date: meeting.date,
        pdf: meeting.pdf ? true : false,
        photos: meeting.photos.length,
        videos: meeting.videos.length,
        tags: meeting.tags,
      }),
    );
  },

  /*
   * Busca um determinado encontro
   */
  async getMeeting(id: number): Promise<Meeting | undefined> {
    const [db, client] = createDb(process.env.DB_CONNECTION, true);
    const meeting = await db.query.meetingTable
      .findFirst({
        columns: {
          id: true,
          title: true,
          description: true,
          date: true,
          coverPhoto: true,
          likes: true,
          pdf: true,
          responsible: true,
        },
        with: {
          photos: {
            columns: {
              id: true,
              link: true,
              name: true,
              date: true,
            },
            with: {
              tags: true,
            },
          },
          videos: {
            columns: {
              id: true,
              link: true,
              name: true,
              date: true,
            },
            with: {
              tags: true,
            },
          },
          tags: true,
        },
        where: {
          id,
        },
      })
      .prepare("get_meeting")
      .execute();

    await client.close();
    if (!meeting) return undefined;

    return {
      id: meeting.id,
      title: meeting.title,
      description: meeting.description,
      responsible: meeting.responsible,
      coverPhoto: getFileUrl(meeting.coverPhoto),
      date: meeting.date,
      pdf: meeting.pdf ? getFileUrl(meeting.pdf) : null,
      photos: meeting.photos.map((photo) => ({
        ...photo,
        date: photo.date ?? new Date(),
        link: getFileUrl(photo.link),
      })),
      videos: meeting.videos.map((video) => ({
        ...video,
        date: video.date ?? new Date(),
        link: getFileUrl(video.link),
      })),
      tags: meeting.tags,
      likes: meeting.likes ?? 0,
    };
  },

  /*
   * Delete um meeting
   */
  async deleteMeeting(id: number): Promise<boolean> {
    try {
      const [db, client] = createDb(process.env.DB_CONNECTION, true);
      const meeting = await db.query.meetingTable
        .findFirst({
          columns: {
            coverPhoto: true,
            pdf: true,
          },
          with: {
            photos: {
              columns: {
                id: true,
                link: true,
              },
              with: {
                tags: true,
              },
            },
            videos: {
              columns: {
                id: true,
                link: true,
              },
              with: {
                tags: true,
              },
            },
            tags: true,
          },
          where: {
            id,
          },
        })
        .prepare("get_meeting_for_delete")
        .execute();

      if (!meeting) {
        return false;
      }

      await deleteFile(meeting.coverPhoto);
      if (meeting.pdf) {
        await deleteFile(meeting.pdf);
      }

      if (meeting.photos.length) {
        await Promise.all(
          meeting.photos.map((photo) => GalleryService.deletePhoto(photo.id)),
        );
      }

      if (meeting.videos.length) {
        await Promise.all(
          meeting.videos.map((video) => GalleryService.deleteVideo(video.id)),
        );
      }

      await db.transaction(async (tx) => {
        await tx.delete(tagToMeeting).where(eq(tagToMeeting.meetingId, id));
        await tx.delete(meetingTable).where(eq(meetingTable.id, id));
      });

      await client.close();
      return true;
    } catch (e) {
      throw e;
    }
  },
};

export { MeetingService };
