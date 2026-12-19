import { type Photo } from './photo';
import { type Videohoto } from './video';

export type MeetingSimple = {
  id: number,
  title: string,
  description: string,
  coverPhoto: string,
  responsible: string,
  date: Date | null,
  pdf: boolean,
  photos: number,
  videos: number,
  tags: {
    id: number,
    name: string,
  }[]
};

export type Meeting = {
  id: number,
  title: string,
  description: string,
  coverPhoto: string,
  responsible: string,
  date: Date | null,
  pdf: string | null,
  likes: number,
  photos: Photo[],
  videos: Video[],
  tags: {
    id: number,
    name: string,
  }[]
};
