export type PromptEntry = {
  key: string;
  category: "memory" | "daily" | "future" | "fun" | "deep";
  zh: string;
  en: string;
};

export const QUESTION_BANK: PromptEntry[] = [
  { key: "mem_01", category: "memory", zh: "第一次见到对方时，你心里的第一印象是什么？", en: "What was your very first impression when we met?" },
  { key: "mem_02", category: "memory", zh: "我们一起吃过最难忘的一顿饭是在哪里？", en: "What is the most unforgettable meal we have shared?" },
  { key: "mem_03", category: "memory", zh: "哪一个瞬间让你突然觉得“就是 TA 了”？", en: "Which moment made you think, 'They are the one'?" },
  { key: "mem_04", category: "memory", zh: "你最怀念我们一起度过的哪个周末？", en: "Which weekend together do you miss the most?" },
  { key: "mem_05", category: "memory", zh: "你手机里最舍不得删的一张合照是哪张？", en: "Which photo of us could you never delete?" },
  { key: "mem_06", category: "memory", zh: "我做过哪件小事其实让你记了很久？", en: "What small thing I did stayed in your memory for a long time?" },
  { key: "daily_01", category: "daily", zh: "今天有什么让你开心的小确幸吗？", en: "What small joy made you smile today?" },
  { key: "daily_02", category: "daily", zh: "此时此刻，你最想和我一起做什么？", en: "Right now, what would you love to do together?" },
  { key: "daily_03", category: "daily", zh: "最近哪个习惯让你觉得生活更舒服了？", en: "What recent habit has made life feel gentler?" },
  { key: "daily_04", category: "daily", zh: "如果今晚突然多出两小时空闲，你想怎么过？", en: "If you had two unexpected free hours tonight, how would you spend them?" },
  { key: "daily_05", category: "daily", zh: "最近有没有哪首歌让你一听就想到我？", en: "Is there a song that instantly reminds you of me lately?" },
  { key: "daily_06", category: "daily", zh: "今天给自己的心情打几分？为什么？", en: "How would you rate your mood today, and why?" },
  { key: "fut_01", category: "future", zh: "下一次见面，你最想先去完成清单上的哪件事？", en: "When we next meet, what should we tick off first?" },
  { key: "fut_02", category: "future", zh: "五年后你希望我们俩过着什么样的周末？", en: "What do you hope our weekends look like five years from now?" },
  { key: "fut_03", category: "future", zh: "你最想和我一起去看一次哪里的日出或日落？", en: "Where would you love to watch a sunrise or sunset together?" },
  { key: "fut_04", category: "future", zh: "如果明年可以安排一次长途旅行，你的首选目的地是？", en: "If we took one long trip next year, where would you pick?" },
  { key: "fut_05", category: "future", zh: "有什么新技能是你想拉着我一起学的？", en: "What new skill would you like us to learn together?" },
  { key: "fut_06", category: "future", zh: "等我们老了，家里一定要有一件什么东西？", en: "When we are old, what one thing must be in our home?" },
  { key: "fun_01", category: "fun", zh: "如果把对方比作一种动物或食物，你会选什么？", en: "If I were an animal or food, what would I be?" },
  { key: "fun_02", category: "fun", zh: "我们俩谁更像猫，谁更像狗？", en: "Between us two, who is more like a cat and who is a dog?" },
  { key: "fun_03", category: "fun", zh: "如果明天我们互换身体一天，你最先做什么？", en: "If we swapped bodies tomorrow, what would you do first?" },
  { key: "fun_04", category: "fun", zh: "你觉得对方最可爱的一个小缺点是什么？", en: "What is my cutest little flaw?" },
  { key: "fun_05", category: "fun", zh: "如果我们的故事拍成电影，你会起什么片名？", en: "If our story were a movie, what would the title be?" },
  { key: "fun_06", category: "fun", zh: "选一种超能力，你觉得哪一个最适合谈恋爱用？", en: "Which superpower would be most useful for dating?" },
  { key: "deep_01", category: "deep", zh: "你觉得被爱最具体的表现是什么？", en: "What makes you feel most concretely loved?" },
  { key: "deep_02", category: "deep", zh: "当你压力很大的时候，最希望我怎么陪你？", en: "When you are stressed, how do you most want me to support you?" },
  { key: "deep_03", category: "deep", zh: "这段关系让你学会了关于自己的什么？", en: "What has our relationship taught you about yourself?" },
  { key: "deep_04", category: "deep", zh: "最近有什么事情是你一直想谢谢我的？", en: "What is something you have been wanting to thank me for?" },
  { key: "deep_05", category: "deep", zh: "什么时候你会觉得最有安全感？", en: "When do you feel the safest and most at ease?" },
  { key: "deep_06", category: "deep", zh: "有哪些情绪是你希望今后我们可以更坦诚分享的？", en: "What feelings do you want us to share even more openly?" },
];
