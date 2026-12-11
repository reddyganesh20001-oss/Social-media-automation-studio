import { Type } from '@google/genai';

export const X_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    post: { type: Type.STRING },
    reply_link: { type: Type.STRING },
    media_prompt_or_notes: { type: Type.STRING },
  },
  required: ['post', 'reply_link', 'media_prompt_or_notes'],
};

export const THREADS_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    post: { type: Type.STRING },
    topic_tag: { type: Type.STRING },
    reply_link: { type: Type.STRING },
    suggested_media_type: { type: Type.STRING },
    media_prompt_or_notes: { type: Type.STRING },
  },
  required: [
    'post',
    'topic_tag',
    'reply_link',
    'suggested_media_type',
    'media_prompt_or_notes',
  ],
};

const CAROUSEL_PACK_SCHEMA_PROP = {
  type: Type.OBJECT,
  properties: {
    document_title: { type: Type.STRING },
    slides: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          slide_num: { type: Type.INTEGER },
          role: { type: Type.STRING },
          title: { type: Type.STRING },
          content: { type: Type.STRING },
        },
        required: ['slide_num', 'role', 'title', 'content'],
      },
    },
  },
  required: ['document_title', 'slides'],
};

export const LINKEDIN_TEXT_ONLY_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    post: { type: Type.STRING },
    first_comment_link: { type: Type.STRING },
  },
  required: ['post', 'first_comment_link'],
};

export const CAROUSEL_ONLY_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    carousel_pack: CAROUSEL_PACK_SCHEMA_PROP,
  },
  required: ['carousel_pack'],
};

export const LINKEDIN_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    post: { type: Type.STRING },
    first_comment_link: { type: Type.STRING },
    carousel_pack: CAROUSEL_PACK_SCHEMA_PROP,
  },
  required: ['post', 'first_comment_link', 'carousel_pack'],
};
