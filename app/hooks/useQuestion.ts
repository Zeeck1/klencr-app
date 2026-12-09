import { useState, useCallback } from 'react';
import {
  askAi,
  uploadQuestionImage,
  uploadQuestionVideo,
  uploadQuestionVideoThumbnail,
  publishQuestion,
  deleteQuestion,
} from '../lib/api';
import type { PreparedVideo } from '../lib/videoUpload';
import { generateLocalVideoThumbnail } from '../lib/videoThumbnail';
import * as FileSystem from 'expo-file-system/legacy';
import { sanitizeClientErrorMessage } from '../lib/aiAnswerErrors';
import { supabase } from '../lib/supabase';
import type { AiAnswer, PostVisibility } from '../types/database';
import type { AiModelName } from '../types/models';

export type SubmittedQuestionMedia =
  | { type: 'image'; previewUrl: string }
  | { type: 'video'; previewUrl: string; durationSec: number };

interface QuestionState {
  questionId: string | null;
  answers: Partial<Record<AiModelName, AiAnswer>>;
  loadingModels: AiModelName[];
  error: string | null;
}

export function useQuestion() {
  const [state, setState] = useState<QuestionState>({
    questionId: null,
    answers: {},
    loadingModels: [],
    error: null,
  });
  const [submitting, setSubmitting] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [uploadingMedia, setUploadingMedia] = useState(false);
  const [submittedMedia, setSubmittedMedia] = useState<SubmittedQuestionMedia | null>(null);

  const submit = useCallback(
    async (
      questionText: string,
      media?: {
        imageUri?: string | null;
        video?: PreparedVideo | null;
      },
      options?: {
        /** AI models the user selected. Must have at least one entry. Defaults to all four. */
        models?: AiModelName[];
        /** Optional custom instruction (system prompt) to focus the AI response. */
        instruction?: string | null;
        /** Run live web search before asking the models. */
        webSearch?: boolean;
        /** Pro-only flagship models (`latest`) vs balanced defaults (`normal`). */
        modelTier?: 'normal' | 'latest';
        /** Free users with media: rewarded ads watched before ask (1 per model). */
        rewardedAdCount?: number;
      },
    ) => {
      const selected: AiModelName[] =
        options?.models && options.models.length > 0
          ? options.models
          : ['claude', 'chatgpt', 'gemini', 'grok'];

      setSubmitting(true);
      setSubmittedMedia(null);
      setState({
        questionId: null,
        answers: {},
        loadingModels: selected,
        error: null,
      });

      try {
        let imageUrl: string | null = null;
        let videoUrl: string | null = null;
        let videoThumbnailUrl: string | null = null;
        let videoDurationSec: number | null = null;

        const imageUri = media?.imageUri;
        const video = media?.video;
        const hasMedia = Boolean(imageUri || video);

        if (hasMedia && questionText.trim().length < 1) {
          throw new Error('Add a caption for your photo or video.');
        }

        if (imageUri || video) {
          setUploadingMedia(true);
          const { data: { session } } = await supabase.auth.getSession();
          if (!session) throw new Error('Not authenticated');

          if (video) {
            const thumbUri = await generateLocalVideoThumbnail(video.uri);
            if (!thumbUri) {
              throw new Error('Could not prepare this video for AI analysis. Try another clip.');
            }
            videoThumbnailUrl = await uploadQuestionVideoThumbnail(thumbUri, session.user.id);
            videoUrl = await uploadQuestionVideo(video.uri, session.user.id, {
              mimeType: video.mimeType,
              fileExtension: video.fileExtension,
              compressed: video.compressed,
            });
            videoDurationSec = video.durationSec;
            void FileSystem.deleteAsync(thumbUri, { idempotent: true }).catch(() => {});
            void FileSystem.deleteAsync(video.uri, { idempotent: true }).catch(() => {});
          } else if (imageUri) {
            imageUrl = await uploadQuestionImage(imageUri, session.user.id);
          }
          setUploadingMedia(false);
        }

        const { questionId } = await askAi(questionText, imageUrl, {
          models: selected,
          instruction: options?.instruction ?? null,
          videoUrl,
          videoThumbnailUrl,
          videoDurationSec,
          source: 'smartfeed',
          webSearch: options?.webSearch ?? false,
          modelTier: options?.modelTier,
          rewardedAdCount: options?.rewardedAdCount,
        });

        if (video && videoThumbnailUrl) {
          setSubmittedMedia({
            type: 'video',
            previewUrl: videoThumbnailUrl,
            durationSec: video.durationSec,
          });
        } else if (imageUrl) {
          setSubmittedMedia({ type: 'image', previewUrl: imageUrl });
        }

        setState((prev) => ({ ...prev, questionId }));

        const pollAnswers = async () => {
          const { data } = await supabase
            .from('ai_answers')
            .select('*')
            .eq('question_id', questionId);

          if (data) {
            const answersMap: Partial<Record<AiModelName, AiAnswer>> = {};
            data.forEach((a: AiAnswer) => { answersMap[a.model_name] = a; });
            const stillLoading = selected.filter((m) => !answersMap[m]);

            setState((prev) => ({ ...prev, answers: answersMap, loadingModels: stillLoading }));

            if (stillLoading.length > 0) {
              setTimeout(pollAnswers, 1500);
            }
          }
        };

        setTimeout(pollAnswers, 2000);
      } catch (err: any) {
        setUploadingMedia(false);
        setState((prev) => ({ ...prev, error: sanitizeClientErrorMessage(err.message), loadingModels: [] }));
      } finally {
        setSubmitting(false);
      }
    },
    [],
  );

  const publish = useCallback(async (isSurprised = false, visibility: PostVisibility = 'public') => {
    if (!state.questionId) return;
    setPublishing(true);
    try {
      await publishQuestion(state.questionId, isSurprised, visibility);
    } catch (err: any) {
      setState((prev) => ({ ...prev, error: sanitizeClientErrorMessage(err.message) }));
    } finally {
      setPublishing(false);
    }
  }, [state.questionId]);

  const discard = useCallback(async () => {
    if (!state.questionId) return;
    try {
      await deleteQuestion(state.questionId);
    } catch (err: any) {
      console.error('Discard error:', err);
    }
    reset();
  }, [state.questionId]);

  const reset = useCallback(() => {
    setState({ questionId: null, answers: {}, loadingModels: [], error: null });
    setSubmittedMedia(null);
    setSubmitting(false);
    setPublishing(false);
    setUploadingMedia(false);
  }, []);

  return {
    ...state,
    submitting,
    publishing,
    uploadingImage: uploadingMedia,
    uploadingMedia,
    submittedMedia,
    submit,
    publish,
    discard,
    reset,
  };
}
