/**
 * 小智·商家短视频生产线
 * 手机优先的本地工作流：商家资料 → 素材 → 文案/镜头 → 配乐/配音 → 时间线 → MP4。
 * 当前不冒充云端 AI：脚本由本地模板辅助；配乐与配音通过用户上传的合法音频文件混入成片。
 */
import { initReferenceVideoStudio } from './reference-video-studio.js';
import { getMerchantExportReadiness } from './merchant-export-readiness.js';
import { getMerchantShotPlan } from './merchant-templates.js';
import { adaptMerchantAiScript } from './merchant-ai-script-adapter.js';
import { getMerchantWorkflowErrorMessage } from './merchant-workflow-error.js';
import { extractMerchantDocumentText } from './merchant-document.js';
import { getSubtitleSafeLayout } from './text-layout.js';
import { getSubtitleFontSize } from './subtitle-sizing.js';
import { getPhotoMotionKeyframes } from './photo-motion.js';
import { getSequenceEdgeOpacity } from './sequence-opacity.js';
import { buildMerchantOutroText } from './merchant-outro.js';
import { getAudioFadeKeyframes } from './audio-fades.js';
import { createDefaultMusicFile } from './default-music.js';
import { createSherpaMatchaZhClient } from './tts/sherpa-matcha-zh-client.js';
import { getVoiceCoverageNote, getVoiceClipDuration } from './voice-coverage.js';
import { splitMerchantRequirements, getMerchantRequirementStats, getNarrationContentCoverage, isRestrictionRequirement, getMerchantCaptionForShot, mergeCaptionRequirements, limitMerchantCaption, validateMerchantMediaFiles, appendMerchantMediaFiles, isVideoMediaFile, getMerchantAudioMix, limitNarrationLines, prioritizeMerchantNarrationLines, suggestMerchantShotIndex, orderMerchantMediaAssignments, resolveMerchantMediaAssignments, getMerchantShotDuration } from './merchant-workflow-rules.js';

export function initAutoWorkflow({ composition, mediaManager, canvasPreview, onCompositionChanged, releaseMediaUrls, onExport }) {
  if (document.getElementById('xiaozhi-workflow-launcher')) return;

  const style = document.createElement('style');
  style.textContent = `
    #xiaozhi-workflow-launcher{position:fixed;right:16px;bottom:18px;z-index:1800;border:0;border-radius:999px;padding:14px 18px;background:linear-gradient(120deg,#7c3aed,#0891b2);color:#fff;font-weight:800;box-shadow:0 8px 28px #0007;cursor:pointer}
    #xiaozhi-workflow{position:fixed;inset:0;z-index:1900;background:#080812f5;display:none;align-items:center;justify-content:center;padding:10px;color:#f5f5ff;font:14px/1.5 system-ui,sans-serif}
    #xiaozhi-workflow.open{display:flex}
    .xzw-card{box-sizing:border-box;width:min(760px,100%);height:min(94dvh,900px);overflow:auto;background:#151526;border:1px solid #383852;border-radius:20px;padding:18px;box-shadow:0 20px 70px #000b}
    .xzw-head{position:sticky;top:-18px;z-index:2;display:flex;justify-content:space-between;align-items:center;gap:12px;background:#151526;padding:8px 0 12px}.xzw-head h2{font-size:20px;margin:0}
    .xzw-close,.xzw-secondary{background:#303047;color:#fff;border:0;border-radius:10px;padding:10px 13px}
    .xzw-intro{color:#b9b9d0;margin:0 0 14px}
    .xzw-steps{display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin:12px 0 18px}
    .xzw-step{padding:8px 4px;border-radius:9px;background:#222238;color:#aaa;text-align:center;font-size:12px}
    .xzw-step b{display:block;color:#c4b5fd;font-size:14px}
    .xzw-section{border:1px solid #33334b;background:#1c1c30;border-radius:14px;padding:13px;margin:12px 0}
    .xzw-section h3{font-size:15px;margin:0 0 10px}
    .xzw-grid{display:grid;grid-template-columns:1fr 1fr;gap:10px}
    .xzw-field{display:block;margin:9px 0}.xzw-field span{display:block;color:#c5c5dc;margin-bottom:6px;font-size:13px}
    .xzw-field textarea,.xzw-field select,.xzw-field input{box-sizing:border-box;width:100%;border:1px solid #454563;background:#10101d;color:#fff;border-radius:10px;padding:11px;font:inherit;min-height:42px}
    .xzw-field textarea{min-height:86px;resize:vertical}
    .xzw-file{border:1px dashed #66668a;border-radius:12px;padding:12px;background:#111121}
    .xzw-check{display:flex;align-items:center;gap:9px;margin:10px 0;color:#d0d0e4}
    .xzw-check input{width:18px;min-height:18px;accent-color:#8b5cf6}
    .xzw-note{color:#a5a5bf;font-size:12px;margin:7px 0 0}
    .xzw-actions{display:flex;gap:9px;flex-wrap:wrap;margin-top:14px}
    .xzw-primary{border:0;border-radius:11px;padding:13px 17px;font-weight:800;background:linear-gradient(120deg,#7c3aed,#0891b2);color:#fff;cursor:pointer;flex:1;min-height:46px}
    .xzw-primary:disabled{opacity:.55}
    .xzw-status{margin-top:13px;padding:12px;border-radius:10px;background:#10101d;color:#c4b5fd;white-space:pre-wrap}
    .xzw-shot{padding:9px 4px;border-bottom:1px solid #34344a;color:#ddd;font-size:13px}
    .xzw-template-guide{margin-top:10px;padding:11px;border:1px solid #41415e;border-radius:11px;background:#141426}.xzw-template-guide>strong{color:#ddd;font-size:13px}.xzw-template-guide small{color:#a5a5bf}
    .xzw-media-map{display:grid;gap:10px;margin-top:10px}.xzw-media-row{display:grid;grid-template-columns:92px minmax(0,1fr);gap:10px;align-items:center;padding:10px;border:1px solid #41415e;border-radius:12px;background:#121222;min-width:0}.xzw-media-thumb{width:92px;height:76px;object-fit:cover;border-radius:8px;background:#080812;display:block}.xzw-media-info{min-width:0;display:grid;gap:7px}.xzw-media-name{font-size:12px;overflow-wrap:anywhere;color:#e5e5f5}.xzw-media-row select{width:100%;min-width:0;background:#0c0c18;color:#fff;border:1px solid #454563;border-radius:8px;padding:9px;min-height:40px}.xzw-media-order{display:flex;gap:7px}.xzw-media-order button{flex:1;min-height:38px;border:1px solid #4b4b68;border-radius:8px;background:#292941;color:#fff;font-size:13px}.xzw-media-order button:disabled{opacity:.35}.xzw-media-preview{position:fixed;inset:0;z-index:2600;background:rgba(0,0,0,.94);display:none;align-items:center;justify-content:center;padding:18px;box-sizing:border-box}.xzw-media-preview.open{display:flex}.xzw-media-preview img,.xzw-media-preview video{max-width:100%;max-height:82dvh;object-fit:contain;border-radius:12px}.xzw-media-preview-close{position:absolute;top:calc(12px + env(safe-area-inset-top));right:14px;min-width:48px;min-height:48px;border:0;border-radius:50%;background:#fff;color:#111;font-size:24px;font-weight:700}.xzw-media-preview-name{position:absolute;left:16px;right:70px;top:calc(20px + env(safe-area-inset-top));color:#fff;font-size:13px;overflow-wrap:anywhere}.xzw-preview{margin-top:12px;padding:12px;border:1px solid #5b4a86;border-radius:11px;background:#17152a}.xzw-preview h4{margin:0 0 8px;font-size:14px}.xzw-preview ul{padding-left:20px;margin:7px 0}.xzw-preview li{margin:5px 0;font-size:12px;color:#d5d5e8}.xzw-preview .xzw-check{font-size:13px}
    .xzw-requirements{display:grid;gap:9px;margin-top:10px}.xzw-requirement{border:1px solid #41415e;border-radius:10px;padding:10px;background:#121222}.xzw-requirement textarea{width:100%;box-sizing:border-box;min-height:54px;background:#0c0c18;color:#fff;border:1px solid #454563;border-radius:8px;padding:9px;font:inherit}.xzw-requirement select{width:100%;margin-top:7px;background:#0c0c18;color:#fff;border:1px solid #454563;border-radius:8px;padding:8px;font:inherit}.xzw-requirement label{font-size:12px;color:#c4b5fd}
    .xzw-badge{display:inline-block;padding:3px 7px;border-radius:6px;background:#30264d;color:#c4b5fd;font-size:11px}
    @media(max-width:560px){
      #xiaozhi-workflow{padding:0;align-items:stretch;justify-content:stretch}
      .xzw-card{width:100%;height:100dvh;max-height:100dvh;min-height:100dvh;border:0;border-radius:0;padding:calc(12px + env(safe-area-inset-top)) 16px calc(24px + env(safe-area-inset-bottom));overflow-x:hidden}
      .xzw-head{top:calc(-12px - env(safe-area-inset-top));padding:calc(12px + env(safe-area-inset-top)) 0 14px;margin-bottom:4px}
      .xzw-head h2{font-size:19px;line-height:1.4}
      .xzw-intro{font-size:14px;line-height:1.75;margin-bottom:16px}
      .xzw-steps{display:flex;overflow-x:auto;gap:8px;margin:14px 0 18px;padding-bottom:4px;scrollbar-width:none}
      .xzw-steps::-webkit-scrollbar{display:none}
      .xzw-step{flex:0 0 78px;padding:10px 5px;border-radius:12px;font-size:12px}
      .xzw-step b{font-size:15px;margin-bottom:3px}
      .xzw-section{padding:17px 14px;margin:14px 0;border-radius:17px}
      .xzw-section h3{font-size:16px;margin-bottom:13px}
      .xzw-grid{grid-template-columns:1fr;gap:4px}
      .xzw-field{margin:12px 0}
      .xzw-field span{font-size:14px;line-height:1.5}
      .xzw-field textarea,.xzw-field select,.xzw-field input{font-size:16px;min-height:48px;padding:12px;border-radius:12px}
      .xzw-field textarea{min-height:112px;line-height:1.65}
      .xzw-file{padding:14px;border-radius:14px}
      .xzw-check{align-items:flex-start;font-size:14px;line-height:1.6}
      .xzw-check input{flex:0 0 20px;width:20px;height:20px;margin-top:2px}
      .xzw-note{font-size:13px;line-height:1.7}
      .xzw-actions{display:grid;grid-template-columns:1fr;gap:10px;margin-top:16px}
      .xzw-primary,.xzw-secondary,.xzw-close{min-height:50px;font-size:15px;border-radius:13px;padding:13px 16px}
      .xzw-status{font-size:14px;line-height:1.7;padding:14px;border-radius:13px}
      .xzw-media-row{grid-template-columns:96px minmax(0,1fr);gap:11px;padding:11px;border-radius:13px}
      .xzw-media-thumb{width:96px;height:82px;border-radius:10px}
      .xzw-media-order button{min-height:44px;font-size:14px}
      .xzw-preview{padding:14px;border-radius:14px}
      .xzw-preview h4{font-size:15px}
      .xzw-preview li{font-size:13px;line-height:1.6}
    }
  `;
  document.head.appendChild(style);

  const launcher = document.createElement('button');
  launcher.id = 'xiaozhi-workflow-launcher';
  launcher.textContent = '✦ 商家短视频生产线';
  document.body.appendChild(launcher);

  const modal = document.createElement('div');
  modal.id = 'xiaozhi-workflow';
  modal.innerHTML = `
    <section class="xzw-card" role="dialog" aria-modal="true" aria-label="商家短视频生产线">
      <div class="xzw-head"><h2>✦ 小智·商家短视频生产线</h2><button class="xzw-close" type="button">关闭</button></div>
      <p class="xzw-intro">把商家素材和介绍放进来，自动整理成镜头、字幕和时间线；照片会自动加入缓慢推拉与平移运镜。目标：一条约30秒的竖屏宣传视频。</p>
      <div class="xzw-steps"><div class="xzw-step"><b>01</b>商家资料</div><div class="xzw-step"><b>02</b>素材上传</div><div class="xzw-step"><b>03</b>文案镜头</div><div class="xzw-step"><b>04</b>配音导出</div></div>

      <div class="xzw-section">
        <h3>01 · 商家资料</h3>
        <div class="xzw-grid">
          <label class="xzw-field"><span>门店 / 品牌名称</span><input id="xzw-shop" placeholder="例如：XX咖啡"></label>
          <label class="xzw-field"><span>行业类型</span><select id="xzw-industry"><option value="餐饮探店">餐饮探店</option><option value="商品宣传">商品 / 产品</option><option value="服装穿搭">服装穿搭</option><option value="美容美发">美容美发</option><option value="酒店民宿">酒店 / 民宿</option><option value="休闲娱乐">休闲娱乐</option><option value="其他门店">其他门店</option></select></label>
        </div>
        <div class="xzw-template-guide" id="xzw-template-guide" aria-live="polite"></div>
        <label class="xzw-field"><span>主打产品 / 服务</span><input id="xzw-product" placeholder="例如：手冲咖啡、招牌牛肉面"></label>
        <label class="xzw-field"><span>门店地址 / 到店方式</span><input id="xzw-address" placeholder="例如：昆明市五华区……"></label>
        <label class="xzw-field"><span>优惠活动（没有可不填）</span><input id="xzw-offer" placeholder="例如：新客到店立减、双人套餐"></label>
        <label class="xzw-field"><span>宣传重点 / 商家原始文案</span><textarea id="xzw-copy" placeholder="把商家介绍、产品卖点、价格、特色、活动等直接粘贴进来。也可以只写几句关键词。"></textarea></label>
        <div class="xzw-grid">
          <label class="xzw-field"><span>视频风格</span><select id="xzw-style"><option value="高级质感">高级质感</option><option value="真实探店">真实探店</option><option value="活泼种草">活泼种草</option><option value="促销转化">促销转化</option></select></label>
          <label class="xzw-field"><span>目标时长</span><select id="xzw-length"><option value="30">约30秒</option><option value="20">约20秒</option><option value="45">约45秒</option></select></label>
        </div>
        <button class="xzw-secondary" id="xzw-save-profile" type="button">保存商家资料到本机</button>
        <p class="xzw-note">只保存文字资料在当前浏览器，不会上传云端。请勿填写顾客隐私信息。</p>
      </div>

      <div class="xzw-section">
        <h3>02 · 上传拍摄素材</h3>
        <label class="xzw-field"><span>门店照片 / 产品照片 / 视频（可多选）</span><div class="xzw-file"><input id="xzw-files" type="file" accept=".jpg,.jpeg,.png,.webp,.gif,.avif,image/jpeg,image/png,image/webp,image/gif,image/avif,video/mp4,video/webm,video/quicktime,.mov" multiple><p class="xzw-note">建议 4–8 个素材；手机首测每次不超过8个，单个视频尽量不超过40MB。优先使用清晰、稳定、光线好的原片。</p></div></label>
        <div id="xzw-file-summary" class="xzw-note">尚未选择素材</div>
        <div id="xzw-media-map" class="xzw-media-map"></div>
        <p class="xzw-note">系统优先按文件名和素材类型推荐镜头用途；没有明显线索时按上传顺序自动安排，不需要逐张确认。你也可以手动调整。</p>
        <div class="xzw-field">
          <span>商家文字要求（可选）</span>
          <div class="xzw-file">
            <label for="xzw-brief-file"><strong>第1步：点这里选择商家文档</strong></label>
            <input id="xzw-brief-file" type="file" accept=".docx,.txt,.md,.csv,.rtf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain,text/markdown,text/csv,application/rtf">
            <p class="xzw-note">支持 Word（.docx）、TXT、Markdown、CSV、RTF，最大10MB。选择后会自动读取文字，填到下面的文本框。</p>
          </div>
        </div>
        <label class="xzw-field"><span>第2步：检查或直接粘贴商家要求</span><textarea id="xzw-brief" placeholder="例如：重点突出招牌菜；必须出现开业优惠；结尾显示门店地址；不要出现其他品牌。没有文档时，也可以直接把商家发来的文字粘贴在这里。"></textarea></label>
        <div id="xzw-brief-status" class="xzw-note">还没有添加文字。上传文档后会自动填入，也可以直接粘贴。</div>
        <div class="xzw-actions"><button class="xzw-secondary" id="xzw-extract-requirements" type="button">第3步：拆解成制作清单</button></div>
        <p class="xzw-note">自动识别“必须出现、重点突出、优惠、地址、不要出现”等要求；你可以逐条修改并指定放在哪个镜头。识别结果需要人工核对。</p>
        <div id="xzw-requirements" class="xzw-requirements"></div>
      </div>

      <div class="xzw-section">
        <h3>03 · 生成宣传文案与镜头安排</h3>
        <label class="xzw-field"><span>配音稿（可修改；可复制或用于录音）</span><textarea id="xzw-narration" placeholder="先点击“生成宣传文案”，再按商家实际情况修改旁白。"></textarea></label>
        <div class="xzw-actions"><button class="xzw-secondary" id="xzw-make-script" type="button">✦ 生成宣传文案</button><button class="xzw-secondary" id="xzw-copy-script" type="button">复制配音稿</button></div>
        <label class="xzw-field"><span>AI 脚本 JSON（粘贴已校验的模型输出，可选）</span><textarea id="xzw-ai-script-json" placeholder="将服务端 AI 脚本接口返回的 JSON 粘贴到这里；不会在浏览器里保存 API Key。"></textarea></label>
        <div class="xzw-actions"><button class="xzw-secondary" id="xzw-apply-ai-script" type="button">应用 AI 脚本到剪辑流程</button><button class="xzw-secondary" id="xzw-clear-ai-script" type="button">退出 AI 脚本</button></div>
        <p class="xzw-note">应用后会替换当前镜头建议、字幕、旁白和片尾引导语；上传素材仍来自你自己，画面建议不是 AI 生成的视频。此入口用于接收已校验的 JSON，尚未连接真实模型请求。</p>
        <p class="xzw-note">配音稿可点击“复制配音稿”保存。当前版本已停用需要境外下载的旧配音引擎，避免在国内网络下反复失败；可先使用手机录音或已有的中文配音文件。</p>
        <label class="xzw-field"><span>画面字幕（每行一句；可单独修改）</span><textarea id="xzw-captions" placeholder="点击生成宣传文案后会自动填入，可按镜头逐句修改。"></textarea></label>
        <div class="xzw-grid">
          <label class="xzw-field"><span>视频画幅</span><select id="xzw-ratio"><option value="9:16">9:16 竖屏（抖音）</option><option value="4:5">4:5（小红书）</option><option value="1:1">1:1 方形</option><option value="16:9">16:9 横屏</option></select></label>
          <label class="xzw-field"><span>字幕样式</span><select id="xzw-subtitle"><option value="bold">醒目粗体</option><option value="clean">简洁高级</option></select></label>
        </div>
        <label class="xzw-check"><input id="xzw-branded-outro" type="checkbox" checked><span>自动添加商家品牌片尾（使用已填写的店名、产品和地址）</span></label>
        <label class="xzw-field"><span>片尾引导语（选填）</span><input id="xzw-cta" placeholder="例如：欢迎到店体验、预约请私信"></label>
        <p class="xzw-note">片尾默认约3秒；没有填写店名时不会生成。引导语留空时使用“欢迎咨询了解”。</p>
      </div>

      <div class="xzw-section">
        <h3>04 · 配乐与配音</h3>
        <label class="xzw-field"><span>背景音乐（可上传已获授权音乐；留空自动使用内置原创轻音乐）</span><input id="xzw-music" type="file" accept="audio/*"></label>
        <label class="xzw-field"><span>配音文件（手机录音或中文AI配音文件）</span><input id="xzw-voice" type="file" accept="audio/*"></label>
        <div class="xzw-section">
          <strong>中文 AI 配音（授权审核中）</strong>
          <p class="xzw-note">上一版 Matcha 中文模型使用的训练数据注明仅限非商业用途，因此已暂停商用接入。我们正在评估授权更清晰的中文模型。当前请使用手机录音或上传配音，不影响其他视频制作功能。</p>
          <label class="xzw-field"><span>语速</span><select id="xzw-ai-voice-speed" disabled><option value="1" selected>标准 1.0×</option></select></label>
          <div class="xzw-actions"><button class="xzw-secondary" id="xzw-ai-voice" type="button" disabled>中文 AI 配音暂未开放</button></div>
          <p class="xzw-note" id="xzw-ai-voice-status" role="status">商用模型和大陆资源托管通过验证后再开放。</p>
        </div>
        <div class="xzw-section">
          <strong>也可以直接用手机录旁白</strong>
          <p class="xzw-note">建议先点击生成配音稿，再安静环境中按稿朗读。录音只在本机处理，不会上传到服务器。</p>
          <div class="xzw-actions"><button class="xzw-secondary" id="xzw-record-start" type="button">开始录音</button><button class="xzw-secondary" id="xzw-record-stop" type="button" disabled>停止并使用录音</button></div>
          <p class="xzw-note" id="xzw-record-status" role="status">等待录音。浏览器会请求麦克风权限。</p>
          <audio id="xzw-record-preview" controls hidden style="width:100%;margin-top:8px"></audio>
        </div>
        <p class="xzw-note">AI 配音模型首次加载约160MB，当前为单音色实验版；正式上线前仍需完成国内资源托管、安卓真机与微信浏览器测试。模型未加载成功时，手机录音和音频上传仍可照常使用。</p>
        <label class="xzw-check"><input id="xzw-original-audio" type="checkbox"><span>保留原视频现场声音（默认关闭，避免盖过配音）</span></label>
        <div class="xzw-grid">
          <label class="xzw-field"><span>背景音乐音量（0–50%）</span><input id="xzw-music-volume" type="number" min="0" max="50" step="1" value="28" inputmode="numeric"></label>
          <label class="xzw-field"><span>配音音量（50–150%）</span><input id="xzw-voice-volume" type="number" min="50" max="150" step="5" value="100" inputmode="numeric"></label>
          <label class="xzw-field"><span>原视频现场声（0–50%）</span><input id="xzw-video-volume" type="number" min="0" max="50" step="1" value="12" inputmode="numeric"></label>
        </div>
        <p class="xzw-note">建议配音 100%；有配音时背景音乐建议 8–15%，没有配音时默认 28%，让纯音乐成片更容易听清。现场声建议 0–12%。</p>
        <p class="xzw-note">未上传配乐时会在本机生成一段原创轻音乐并循环铺底；上传自己的音乐时优先使用上传文件。配乐会自动降低音量，配音放在独立音轨并优先突出。手机首测时，配乐和配音分别不超过40MB、合计不超过60MB。默认关闭拍摄视频自带声音，避免环境噪声影响成片；需要保留现场声时可勾选。当前版本不再加载境外配音模型；需要人声时，请上传手机录音或已有的中文配音音频。</p>
      </div>

      <label class="xzw-field"><span>手机导出方案</span><select id="xzw-export-preset"><option value="mobile">手机稳定优先 · 720p / 24fps / 中等画质</option><option value="clear">画面清晰优先 · 720p / 30fps / 高画质</option></select></label>
      <p class="xzw-note">手机稳定优先方案会减少视频帧数和编码负担，更适合先在手机上测试；不同手机的内存和浏览器仍会影响导出结果。</p>
      <div class="xzw-actions"><button class="xzw-secondary" id="xzw-build-preview" type="button">先生成制作预览 / 检查遗漏</button></div>
      <div id="xzw-production-preview"></div>
      <div class="xzw-actions"><button class="xzw-primary" id="xzw-generate" type="button">✦ 确认后自动编排</button><button class="xzw-secondary" id="xzw-export" type="button">导出 MP4</button></div>
      <div class="xzw-status" id="xzw-status">等待商家资料和素材。编排完成后可预览、修改字幕，再导出视频。</div>
      <div id="xzw-shots"></div>
      <p class="xzw-note">首版使用浏览器本地规则化脚本与剪辑，不会凭空生成不存在的店铺画面。视频导出依赖手机内存和浏览器性能；建议先用少量素材、720×1280测试。请确保素材和音乐有商用授权。</p>
    </section>`;
  document.body.appendChild(modal);
  const mediaPreview = document.createElement('div');
  mediaPreview.className = 'xzw-media-preview';
  mediaPreview.innerHTML = '<button type="button" class="xzw-media-preview-close" aria-label="关闭预览">×</button><div class="xzw-media-preview-name"></div><div class="xzw-media-preview-stage"></div>';
  document.body.appendChild(mediaPreview);
  const closeMediaPreview = () => {
    mediaPreview.classList.remove('open');
    const active = mediaPreview.querySelector('video');
    if (active) { active.pause(); active.removeAttribute('src'); active.load(); }
    mediaPreview.querySelector('.xzw-media-preview-stage').innerHTML = '';
  };
  const openMediaPreview = (file, url) => {
    const stage = mediaPreview.querySelector('.xzw-media-preview-stage');
    stage.innerHTML = '';
    mediaPreview.querySelector('.xzw-media-preview-name').textContent = file.name;
    let element;
    if (isVideoMediaFile(file)) {
      element = document.createElement('video');
      element.controls = true;
      element.playsInline = true;
      element.preload = 'metadata';
    } else {
      element = document.createElement('img');
      element.alt = file.name;
    }
    element.src = url;
    stage.appendChild(element);
    mediaPreview.classList.add('open');
  };
  mediaPreview.querySelector('.xzw-media-preview-close').addEventListener('click', closeMediaPreview);
  mediaPreview.addEventListener('click', event => { if (event.target === mediaPreview) closeMediaPreview(); });
  initReferenceVideoStudio(modal);

  const $ = (id) => { const element = modal.querySelector('#' + id); if (!element) throw new Error('商家工作台缺少页面元素 #' + id); return element; };
  const setStatus = (message) => { $('xzw-status').textContent = message; };
  // Capture taps at the modal boundary first. This gives immediate feedback on
  // mobile browsers even if a later workflow callback encounters an exception.
  modal.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button || !modal.contains(button)) return;
    if (button.id === 'xzw-build-preview') setStatus('已收到点击，正在检查素材和商家文案……');
    if (button.id === 'xzw-generate') setStatus('已收到点击，正在启动自动编排……');
  }, true);
  let productionPreviewReady = false;
  let productionGeneration = 0;
  let activeProductionRun = null;
  let captionsManuallyEdited = false;
  let orderedMediaFiles = [];
  const mediaRoleByFile = new Map();
  let activeAiShotPlan = null;
  let activeAiCta = '';
  const mediaPreviewUrls = new Map();
  const clearMediaPreviewUrls = () => {
    mediaPreviewUrls.forEach(url => URL.revokeObjectURL(url));
    mediaPreviewUrls.clear();
  };
  const invalidateProductionPreview = () => {
    productionGeneration += 1;
    productionPreviewReady = false;
    $('xzw-production-preview').innerHTML = '';
  };
  const roleOptions = () => activeAiShotPlan || getMerchantShotPlan($('xzw-industry').value, Math.max(1, orderedMediaFiles.length || 6));
  const suggestShotForFile = (file, plans) => suggestMerchantShotIndex(file.name, plans);
  const renderMediaMapping = () => {
    const files = orderedMediaFiles;
    const plans = roleOptions();
    const container = $('xzw-media-map');
    container.innerHTML = '';
    closeMediaPreview();
    clearMediaPreviewUrls();
    files.forEach((file, index) => {
      const row = document.createElement('div');
      row.className = 'xzw-media-row';
      const previewUrl = URL.createObjectURL(file);
      mediaPreviewUrls.set(file, previewUrl);
      let thumb;
      if (!isVideoMediaFile(file)) {
        thumb = document.createElement('img');
        thumb.alt = file.name;
        thumb.src = previewUrl;
      } else {
        thumb = document.createElement('video');
        thumb.muted = true;
        thumb.playsInline = true;
        thumb.preload = 'metadata';
        thumb.src = previewUrl;
        thumb.setAttribute('aria-label', file.name + ' 视频预览');
      }
      thumb.className = 'xzw-media-thumb';
      thumb.setAttribute('role', 'button');
      thumb.setAttribute('tabindex', '0');
      thumb.setAttribute('aria-label', '放大预览：' + file.name);
      thumb.addEventListener('click', () => openMediaPreview(file, previewUrl));
      thumb.addEventListener('keydown', event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); openMediaPreview(file, previewUrl); } });
      const info = document.createElement('div');
      info.className = 'xzw-media-info';
      const name = document.createElement('span');
      name.className = 'xzw-media-name';
      name.textContent = (isVideoMediaFile(file) ? '🎬 ' : '🖼️ ') + file.name;
      const select = document.createElement('select');
      select.className = 'xzw-media-role';
      select.setAttribute('aria-label', file.name + ' 的镜头用途');
      const unassigned = document.createElement('option');
      unassigned.value = '';
      unassigned.textContent = '自动安排（默认，可手动调整）';
      select.appendChild(unassigned);
      plans.forEach((plan, planIndex) => {
        const option = document.createElement('option');
        option.value = String(planIndex);
        option.textContent = '镜头 ' + (planIndex + 1) + ' · ' + plan.role;
        select.appendChild(option);
      });
      const hasSavedRole = mediaRoleByFile.has(file);
      let suggestedShot = hasSavedRole ? mediaRoleByFile.get(file) : null;
      if (hasSavedRole && suggestedShot === null) {
        // Preserve an explicit "automatic arrangement" choice across reorder
        // and rerender operations instead of silently replacing it with a guess.
        select.value = '';
      } else {
        // A shorter media list can shrink the shot plan. Never keep a stale
        // out-of-range role that might unexpectedly become active if more files
        // are added later.
        if (!Number.isInteger(suggestedShot) || suggestedShot < 0 || suggestedShot >= plans.length) {
          mediaRoleByFile.delete(file);
          suggestedShot = suggestShotForFile(file, plans) ?? (index % Math.max(1, plans.length));
        }
        select.value = String(suggestedShot);
      }
      select.addEventListener('change', () => {
        if (select.value === '') mediaRoleByFile.set(file, null);
        else mediaRoleByFile.set(file, Number(select.value));
        invalidateProductionPreview();
      });
      const order = document.createElement('div');
      order.className = 'xzw-media-order';
      const up = document.createElement('button');
      up.type = 'button'; up.textContent = '上移'; up.disabled = index === 0;
      up.addEventListener('click', () => moveMedia(index, -1));
      const down = document.createElement('button');
      down.type = 'button'; down.textContent = '下移'; down.disabled = index === files.length - 1;
      down.addEventListener('click', () => moveMedia(index, 1));
      const preview = document.createElement('button');
      preview.type = 'button'; preview.textContent = '放大预览';
      preview.addEventListener('click', () => openMediaPreview(file, previewUrl));
      const remove = document.createElement('button');
      remove.type = 'button'; remove.textContent = '删除';
      remove.setAttribute('aria-label', '删除素材：' + file.name);
      remove.addEventListener('click', () => removeMedia(index));
      order.append(preview, up, down, remove);
      info.append(name, select, order);
      row.append(thumb, info);
      container.appendChild(row);
    });
    const requirementPlans = plans;
    $('xzw-requirements').querySelectorAll('.xzw-requirement-shot').forEach(select => {
      const previous = Number(select.value);
      select.innerHTML = '';
      requirementPlans.forEach((plan, index) => {
        const option = document.createElement('option');
        option.value = String(index);
        option.textContent = '安排到镜头 ' + (index + 1) + ' · ' + plan.role;
        select.appendChild(option);
      });
      select.value = String(Math.min(previous, requirementPlans.length - 1));
    });
    invalidateProductionPreview();
  };
  const syncMediaRolesFromDOM = () => {
    const selects = Array.from($('xzw-media-map').querySelectorAll('.xzw-media-role'));
    selects.forEach((select, index) => {
      const file = orderedMediaFiles[index];
      if (file && select.value === '') mediaRoleByFile.set(file, null);
      else if (file) mediaRoleByFile.set(file, Number(select.value));
    });
  };
  const moveMedia = (index, delta) => {
    const next = index + delta;
    if (next < 0 || next >= orderedMediaFiles.length) return;
    // Save every manually selected shot role before rebuilding the rows.
    // Otherwise a simple up/down tap would silently reset the other selections.
    syncMediaRolesFromDOM();
    [orderedMediaFiles[index], orderedMediaFiles[next]] = [orderedMediaFiles[next], orderedMediaFiles[index]];
    renderMediaMapping();
    invalidateProductionPreview();
  };
  const updateMediaSummary = () => {
    const size = orderedMediaFiles.reduce((total, file) => total + file.size, 0);
    $('xzw-file-summary').textContent = orderedMediaFiles.length
      ? orderedMediaFiles.length + ' 个素材 · ' + (size / 1024 / 1024).toFixed(1) + ' MB'
      : '尚未选择素材';
  };
  const removeMedia = (index) => {
    if (index < 0 || index >= orderedMediaFiles.length) return;
    syncMediaRolesFromDOM();
    const [removed] = orderedMediaFiles.splice(index, 1);
    mediaRoleByFile.delete(removed);
    renderMediaMapping();
    updateMediaSummary();
    invalidateProductionPreview();
    setStatus('已移除素材：' + removed.name + '。其他素材的镜头用途和顺序已保留。');
  };
  const getMediaAssignments = () => resolveMerchantMediaAssignments(
    Array.from($('xzw-media-map').querySelectorAll('.xzw-media-role')).map((select, index) => ({
      fileIndex: index,
      shotIndex: select.value === '' ? null : Number(select.value)
    })),
    roleOptions().length
  );

  // Mobile-first local voice recording. Audio stays in this browser and is
  // queued as the same File input used by the existing timeline importer.
  let pendingVoiceFile = null;
  let matchaZhClient = null;
  let aiVoiceGenerationInProgress = false;
  let voiceRecorder = null;
  let voiceStream = null;
  let voiceChunks = [];
  let voicePreviewUrl = null;
  let voiceRecordingTimer = null;
  let voiceRecordingStartedAt = 0;
  let discardVoiceRecording = false;
  // Invalidates a pending microphone permission request when the workflow closes.
  let voiceRequestToken = 0;
  const formatVoiceRecordingTime = elapsedMs => {
    const totalSeconds = Math.floor(Math.max(0, elapsedMs) / 1000);
    return String(Math.floor(totalSeconds / 60)).padStart(2, '0') + ':' + String(totalSeconds % 60).padStart(2, '0');
  };
  const stopVoiceRecordingTimer = () => {
    if (voiceRecordingTimer !== null) clearInterval(voiceRecordingTimer);
    voiceRecordingTimer = null;
    voiceRecordingStartedAt = 0;
  };
  const stopVoiceTracks = () => {
    if (voiceStream) voiceStream.getTracks().forEach(track => track.stop());
    voiceStream = null;
  };
  const resetVoicePreview = () => {
    if (voicePreviewUrl) URL.revokeObjectURL(voicePreviewUrl);
    voicePreviewUrl = null;
    const preview = $('xzw-record-preview');
    preview.pause();
    preview.removeAttribute('src');
    preview.hidden = true;
    preview.load();
  };
  $('xzw-ai-voice').addEventListener('click', async () => {
    const narration = $('xzw-narration').value.trim();
    const status = $('xzw-ai-voice-status');
    const button = $('xzw-ai-voice');
    if (!narration) { status.textContent = '请先生成或填写配音稿，再生成中文 AI 配音。'; $('xzw-narration').focus(); return; }
    if (aiVoiceGenerationInProgress) return;
    if (!window.isSecureContext || typeof Worker !== 'function') { status.textContent = '当前浏览器环境不支持安全的本地 AI 配音。请使用 HTTPS 页面，或改用手机录音/上传音频。'; return; }
    const workerUrl = new URL(import.meta.env.BASE_URL + 'tts/matcha-zh/sherpa-onnx-tts.worker.js', window.location.origin);
    if (!matchaZhClient && !window.confirm('首次加载中文 AI 配音模型约需下载160MB，耗时取决于网络和手机性能。模型只在本机浏览器运行。是否继续？')) return;
    aiVoiceGenerationInProgress = true;
    button.disabled = true;
    try {
      if (!matchaZhClient) {
        status.textContent = '正在检查同源模型资源……';
        const response = await fetch(workerUrl, { method: 'HEAD', cache: 'no-store', credentials: 'same-origin' });
        if (!response.ok) throw new Error('中文 AI 模型文件尚未部署到当前站点。请先完成模型资源托管；你仍可使用手机录音或上传配音。');
        matchaZhClient = createSherpaMatchaZhClient({ workerUrl, onProgress: progress => {
          if (progress.stage === 'loading') status.textContent = '正在本机加载中文模型：' + (progress.message || '请稍候……');
          else if (progress.stage === 'ready') status.textContent = '中文模型已就绪，正在生成配音……';
          else if (progress.stage === 'generating') status.textContent = progress.progress === null ? '正在生成中文配音……' : '正在生成中文配音：' + Math.round(progress.progress * 100) + '%';
        } });
        await matchaZhClient.ready;
      }
      status.textContent = '正在生成中文配音，请不要关闭工作台……';
      const file = await matchaZhClient.generate(narration, { speed: Number($('xzw-ai-voice-speed').value) || 1 });
      if (!file.size || file.size > 40 * 1024 * 1024) throw new Error('生成的配音文件为空或超过40MB，请缩短配音稿后重试。');
      pendingVoiceFile = file;
      $('xzw-voice').value = '';
      resetVoicePreview();
      voicePreviewUrl = URL.createObjectURL(file);
      const preview = $('xzw-record-preview');
      preview.src = voicePreviewUrl;
      preview.hidden = false;
      invalidateProductionPreview();
      status.textContent = '中文 AI 配音已生成并暂存在本机。请试听确认；点击“自动编排商家视频”即可加入配音轨。当前模型为单音色实验版。';
      $('xzw-record-status').textContent = 'AI 配音已生成；也可以继续录音或重新生成。';
    } catch (error) {
      status.textContent = '中文 AI 配音暂不可用：' + (error?.message || '未知错误') + '。你仍可使用手机录音或上传已有配音。';
      if (matchaZhClient && /failed|timed out|closed|crashed/i.test(error?.message || '')) { matchaZhClient.dispose(); matchaZhClient = null; }
    } finally { aiVoiceGenerationInProgress = false; button.disabled = false; }
  });

  $('xzw-record-start').addEventListener('click', async () => {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
      $('xzw-record-status').textContent = '当前浏览器不支持网页录音。请使用手机系统录音后，通过上方“配音文件”上传。';
      return;
    }
    if (!window.isSecureContext) {
      $('xzw-record-status').textContent = '浏览器未处于安全连接，无法申请麦克风。请通过 HTTPS 页面打开小智视频。';
      return;
    }
    $('xzw-record-start').disabled = true;
    $('xzw-record-status').textContent = '正在申请麦克风权限……';
    const requestToken = ++voiceRequestToken;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
      });
      // The user may close the workflow while the browser permission prompt is open.
      // Never start a recorder for a hidden/stale session; release the granted stream.
      if (requestToken !== voiceRequestToken || !modal.classList.contains('open')) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      voiceStream = stream;
      const mimeCandidates = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm'];
      const mimeType = mimeCandidates.find(type => MediaRecorder.isTypeSupported?.(type));
      voiceRecorder = mimeType ? new MediaRecorder(voiceStream, { mimeType }) : new MediaRecorder(voiceStream);
      voiceChunks = [];
      discardVoiceRecording = false;
      voiceRecorder.ondataavailable = event => {
        if (event.data?.size) voiceChunks.push(event.data);
        const total = voiceChunks.reduce((sum, chunk) => sum + chunk.size, 0);
        if (total > 40 * 1024 * 1024 && voiceRecorder?.state === 'recording') {
          $('xzw-record-status').textContent = '录音超过40MB，已自动停止。请缩短旁白后重新录制。';
          voiceRecorder.stop();
        }
      };
      voiceRecorder.onerror = () => {
        stopVoiceRecordingTimer();
        stopVoiceTracks();
        // Prevent a later onstop event from treating a failed partial recording as valid audio.
        if (voiceRecorder) voiceRecorder.onstop = null;
        voiceRecorder = null;
        voiceChunks = [];
        $('xzw-record-start').disabled = false;
        $('xzw-record-stop').disabled = true;
        $('xzw-record-status').textContent = '录音发生错误。请检查麦克风权限，或改用手机系统录音上传。';
      };
      voiceRecorder.onstop = () => {
        stopVoiceRecordingTimer();
        stopVoiceTracks();
        $('xzw-record-start').disabled = false;
        $('xzw-record-stop').disabled = true;
        const blob = new Blob(voiceChunks, { type: voiceRecorder?.mimeType || 'audio/webm' });
        voiceRecorder = null;
        voiceChunks = [];
        if (discardVoiceRecording) {
          discardVoiceRecording = false;
          resetVoicePreview();
          return;
        }
        if (!blob.size || blob.size > 40 * 1024 * 1024) {
          $('xzw-record-status').textContent = '录音为空或超过40MB，请重新录制。';
          return;
        }
        const extension = blob.type.includes('mp4') ? 'm4a' : 'webm';
        pendingVoiceFile = new File([blob], '小智手机录音.' + extension, { type: blob.type });
        $('xzw-voice').value = '';
        resetVoicePreview();
        voicePreviewUrl = URL.createObjectURL(blob);
        const preview = $('xzw-record-preview');
        preview.src = voicePreviewUrl;
        preview.hidden = false;
        $('xzw-record-status').textContent = '录音已保存到本次工作台，可先试听；自动编排时会加入配音轨。';
        invalidateProductionPreview();
      };
      voiceRecorder.start(1000);
      voiceRecordingStartedAt = Date.now();
      const updateVoiceRecordingStatus = () => {
        $('xzw-record-status').textContent = '正在录音 ' + formatVoiceRecordingTime(Date.now() - voiceRecordingStartedAt) + '……请自然朗读配音稿；录音大小上限40MB。';
      };
      updateVoiceRecordingStatus();
      voiceRecordingTimer = setInterval(updateVoiceRecordingStatus, 500);
      $('xzw-record-stop').disabled = false;
    } catch (error) {
      // A rejected permission prompt after closing the modal must not update stale UI.
      if (requestToken !== voiceRequestToken) return;
      stopVoiceRecordingTimer();
      stopVoiceTracks();
      voiceRecorder = null;
      $('xzw-record-start').disabled = false;
      $('xzw-record-stop').disabled = true;
      $('xzw-record-status').textContent = '无法开启麦克风：' + (error?.name === 'NotAllowedError' ? '请在浏览器设置中允许麦克风权限。' : (error?.message || '未知错误')) + '。也可以用手机系统录音后上传。';
    }
  });
  $('xzw-record-stop').addEventListener('click', () => {
    if (voiceRecorder?.state === 'recording') {
      $('xzw-record-status').textContent = '正在整理录音……';
      voiceRecorder.stop();
    }
  });
  const ttsChannel = typeof BroadcastChannel !== 'undefined'
    ? new BroadcastChannel('xiaozhi-tts-audio-v1') : null;
  if (ttsChannel) {
    ttsChannel.onmessage = async (event) => {
      const data = event.data || {};
      if (data.type !== 'xiaozhi-tts-audio' || !(data.blob instanceof Blob)) return;
      if (!data.blob.size || data.blob.size > 40 * 1024 * 1024) {
        setStatus('收到的配音文件为空或超过40MB，请在配音实验室下载后手动上传。');
        return;
      }
      const file = new File([data.blob], '小智普通话配音.wav', { type: 'audio/wav' });
      pendingVoiceFile = file;
      // A newly received voice track changes the production inputs. If a render
      // is currently arranging media, stop that stale run and keep this WAV queued.
      invalidateProductionPreview();
      if ($('xzw-generate').disabled) {
        ttsChannel.postMessage({ type: 'xiaozhi-tts-audio-ack' });
        setStatus('普通话配音已收到并暂存。当前编排已停止，请重新点击自动编排，系统会把这段配音加入新视频。');
        return;
      }
      if (!composition.clips.length) {
        // The file is safely buffered for the next auto-arrange operation.
        ttsChannel.postMessage({ type: 'xiaozhi-tts-audio-ack' });
        setStatus('普通话配音已自动传回工作台并暂存。接下来点击“自动编排商家视频”，配音会自动加入时间线。');
        return;
      }
      const voiceGeneration = productionGeneration;
      try {
        const voice = await mediaManager.importFile(file, { startTime: 0, trackIndex: 5 });
        if (!voice) throw new Error('配音音轨导入失败');
        if (voiceGeneration !== productionGeneration) {
          // The merchant changed or closed the workflow while this file was
          // importing. Remove the stale clip and keep the WAV queued for the
          // next explicit production attempt.
          composition.removeClip(voice.id);
          onCompositionChanged();
          pendingVoiceFile = file;
          return;
        }
        voice.volume = 1;
        voice.duration = Math.min(composition.duration, voice.duration);
        voice.trimEnd = (voice.trimStart || 0) + voice.duration;
        pendingVoiceFile = null;
        onCompositionChanged();
        // ACK only after the audio is imported, so the TTS page does not
        // mistake a failed import for a successful delivery.
        ttsChannel.postMessage({ type: 'xiaozhi-tts-audio-ack' });
        setStatus('普通话配音已自动传回，并加入时间线的配音轨。可以试听或继续导出。');
      } catch (error) {
        pendingVoiceFile = file;
        setStatus('配音已收到，但自动加入时间线失败：' + (error?.message || '未知错误') + '。已暂存，可重新编排时自动加入，或手动上传。');
      }
    };
  }
  const profileKeys = ['shop','industry','product','address','offer','copy','brief','style','length','cta'];
  // Any change to information used by the production check makes its previous
  // approval stale. Require a fresh check before arranging the updated video.
  const captionSourceKeys = new Set(['shop', 'industry', 'product', 'address', 'offer', 'copy', 'brief']);
  profileKeys.forEach(key => {
    const field = $('xzw-' + key);
    const handleProfileChange = () => {
      // A deliberate caption edit belongs to the old merchant facts once the
      // source copy changes. Rebuild captions from the current brief on arrange.
      if (captionSourceKeys.has(key)) captionsManuallyEdited = false;
      if (key === 'industry') {
        // Shot indexes have different meanings across industries. Rebuild the
        // suggestions rather than carrying a restaurant role into a salon or shop.
        mediaRoleByFile.clear();
        renderMediaMapping();
        return;
      }
      invalidateProductionPreview();
    };
    field?.addEventListener('input', handleProfileChange);
    field?.addEventListener('change', handleProfileChange);
  });
  $('xzw-captions').addEventListener('input', () => {
    captionsManuallyEdited = true;
    invalidateProductionPreview();
  });
  // The narration is separate from on-screen captions and may be edited after
  // the preview, so changing it must also invalidate the approved snapshot.
  $('xzw-narration').addEventListener('input', invalidateProductionPreview);
  $('xzw-narration').addEventListener('change', invalidateProductionPreview);
  $('xzw-requirements').addEventListener('input', invalidateProductionPreview);
  $('xzw-requirements').addEventListener('change', invalidateProductionPreview);
  $('xzw-media-map').addEventListener('change', event => {
    if (event.target?.classList?.contains('xzw-media-role')) invalidateProductionPreview();
  });
  // Audio choices and mix levels also affect the final render, so they must
  // invalidate the approval just like copy, captions, and visual settings.
  ['xzw-ratio', 'xzw-subtitle', 'xzw-branded-outro', 'xzw-cta',
    'xzw-music', 'xzw-voice', 'xzw-original-audio',
    'xzw-music-volume', 'xzw-voice-volume', 'xzw-video-volume', 'xzw-export-preset'].forEach(id => {
    $(id)?.addEventListener('change', invalidateProductionPreview);
    $(id)?.addEventListener('input', invalidateProductionPreview);
  });
  const readProfile = () => Object.fromEntries(profileKeys.map(key => [key, $('xzw-' + key).value]));
  const renderTemplateGuide = () => {
    const plan = getMerchantShotPlan($('xzw-industry').value, 6);
    $('xzw-template-guide').innerHTML = '<strong>行业镜头模板 · 拍摄参考</strong>' +
      '<p class="xzw-note">按顺序拍摄更容易形成完整故事；素材不足时可先拍前几项。内容只是拍摄建议，不代表门店已经具备相关项目。</p>' +
      plan.map((item, index) => '<div class="xzw-shot"><span class="xzw-badge">0' + (index + 1) + '</span> <b>' + escapeHtml(item.role) + '</b><br>' +
        '<span>' + escapeHtml(item.caption) + '</span><br><small>拍摄建议：' + escapeHtml(item.tip) + '</small></div>').join('');
  };
  $('xzw-industry').addEventListener('change', () => {
    activeAiShotPlan = null;
    activeAiCta = '';
    // Shot-role indexes belong to the previous industry's template. Rebuild
    // the mapping instead of silently keeping an old index with a new meaning.
    syncMediaRolesFromDOM();
    mediaRoleByFile.clear();
    renderTemplateGuide();
    renderMediaMapping();
    invalidateProductionPreview();
  });
  const saveProfile = () => {
    try { localStorage.setItem('xiaozhi-merchant-profile-v1', JSON.stringify(readProfile())); setStatus('商家资料已保存在这台手机的当前浏览器中。'); }
    catch (e) { setStatus('浏览器暂时无法保存资料，请检查存储空间。'); }
  };
  try {
    const saved = JSON.parse(localStorage.getItem('xiaozhi-merchant-profile-v1') || 'null');
    if (saved) profileKeys.forEach(key => { if (saved[key] !== undefined) $('xzw-' + key).value = saved[key]; });
  } catch (e) {}
  renderTemplateGuide();
  $('xzw-save-profile').addEventListener('click', saveProfile);
  $('xzw-apply-ai-script').addEventListener('click', () => {
    try {
      const raw = $('xzw-ai-script-json').value.trim();
      if (!raw) throw new Error('请先粘贴 AI 脚本 JSON。');
      const adapted = adaptMerchantAiScript(JSON.parse(raw));
      activeAiShotPlan = adapted.shotPlan;
      activeAiCta = adapted.cta;
      mediaRoleByFile.clear();
      renderMediaMapping();
      $('xzw-narration').value = adapted.narration;
      $('xzw-captions').value = adapted.captions.join('\\n');
      $('xzw-cta').value = adapted.cta;
      captionsManuallyEdited = false;
      invalidateProductionPreview();
      setStatus('AI 脚本已应用：' + adapted.shotPlan.length + ' 个镜头，计划时长约 ' + adapted.totalPlannedSeconds + ' 秒。请检查镜头与素材匹配、字幕和事实信息，再生成视频。');
    } catch (error) {
      setStatus('AI 脚本未应用：' + (error?.message || 'JSON 格式或字段不正确'));
    }
  });
  $('xzw-clear-ai-script').addEventListener('click', () => {
    activeAiShotPlan = null;
    activeAiCta = '';
    mediaRoleByFile.clear();
    renderMediaMapping();
    invalidateProductionPreview();
    setStatus('已退出 AI 脚本，恢复当前行业模板。请重新生成宣传文案。');
  });
  $('xzw-make-script').addEventListener('click', () => {
    if (activeAiShotPlan) { activeAiShotPlan = null; activeAiCta = ''; mediaRoleByFile.clear(); renderMediaMapping(); }
    const profile = readProfile();
    const shotCount = Math.max(1, orderedMediaFiles.length || 6);
    $('xzw-narration').value = makeScript(profile).join('\n');
    $('xzw-captions').value = makeCaptions(profile, shotCount).join('\n');
    captionsManuallyEdited = false;
    setStatus('已根据商家资料和文档要求生成配音稿、逐镜字幕。请核对每一条信息，尤其价格、优惠和地址；限制类要求不会被写进字幕。' + (narrationDraftOmittedLines || narrationDraftTruncated ? '\n配音稿已控制在480字以内，较长内容可能未全部进入旁白；完整要求仍保留在商家文档和镜头清单中，请检查字幕。' : '') + (narrationDraftMissingPoints.length ? '\n以下商家重点未完整进入配音稿，请检查并补入字幕或手动精简：' + narrationDraftMissingPoints.join('；') : ''));
  });
  $('xzw-copy-script').addEventListener('click', async () => {
    const script = $('xzw-narration').value.trim();
    if (!script) { setStatus('请先生成或填写配音稿。'); return; }
    try {
      await navigator.clipboard.writeText(script);
      setStatus('配音稿已复制，可以粘贴到中文AI配音工具。');
    } catch (e) {
      $('xzw-narration').focus();
      $('xzw-narration').select();
      setStatus('浏览器未允许自动复制，已选中配音稿，请长按文字选择复制。');
    }
  });
  const closeWorkflow = () => {
    // Closing also cancels any unresolved microphone permission request.
    voiceRequestToken += 1;
    $('xzw-record-start').disabled = false;
    // Closing the workflow means the merchant has left this production attempt.
    // Invalidate any async imports so they cannot finish into a hidden, stale session.
    invalidateProductionPreview();
    closeMediaPreview();
    if (voiceRecorder?.state === 'recording') {
      discardVoiceRecording = true;
      voiceRecorder.stop();
    } else {
      stopVoiceRecordingTimer();
      stopVoiceTracks();
    }
    resetVoicePreview();
    if (matchaZhClient) { matchaZhClient.dispose(); matchaZhClient = null; }
    aiVoiceGenerationInProgress = false;
    $('xzw-ai-voice').disabled = false;
    modal.classList.remove('open');
  };
  launcher.addEventListener('click', () => modal.classList.add('open'));
  modal.querySelector('.xzw-close').addEventListener('click', closeWorkflow);
  modal.addEventListener('click', event => { if (event.target === modal) closeWorkflow(); });
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    if (mediaPreview.classList.contains('open')) closeMediaPreview();
    else if (modal.classList.contains('open')) closeWorkflow();
  });
  $('xzw-files').addEventListener('change', () => {
    const selected = Array.from($('xzw-files').files || []);
    // Reset the picker so the same file can be selected again later if needed.
    $('xzw-files').value = '';
    if (!selected.length) return;
    syncMediaRolesFromDOM();
    const result = appendMerchantMediaFiles(orderedMediaFiles, selected);
    if (!result.valid) {
      setStatus(result.message + ' 已保留之前添加的素材，没有清空。');
      updateMediaSummary();
      return;
    }
    orderedMediaFiles = result.files;
    const size = orderedMediaFiles.reduce((n, f) => n + f.size, 0);
    updateMediaSummary();
    invalidateProductionPreview();
    renderMediaMapping();
    const duplicateNote = result.duplicateCount ? '，跳过重复文件 ' + result.duplicateCount + ' 个' : '';
    setStatus('本次新增 ' + result.addedCount + ' 个素材' + duplicateNote + '。当前共 ' + orderedMediaFiles.length + ' 个，系统已自动安排镜头，可直接生成；需要时再手动调整。');
  });
  $('xzw-extract-requirements').addEventListener('click', () => {
    const source = $('xzw-brief').value.trim();
    invalidateProductionPreview();
    const stats = getMerchantRequirementStats(source, 16);
    const unique = stats.requirements;
    const container = $('xzw-requirements');
    container.innerHTML = '';
    if (!unique.length) {
      container.dataset.sourceText = '';
      container.dataset.omittedCount = '0';
      setStatus('请先上传文档或粘贴商家要求，再提取制作清单。');
      return;
    }
    const selectedCount = Math.max(1, Math.min(8, orderedMediaFiles.length || 6));
    const shotOptions = getMerchantShotPlan($('xzw-industry').value, selectedCount);
    const classify = text => {
      if (/地址|位置|导航|电话|联系|营业时间|结尾|到店/.test(text)) return shotOptions.length - 1;
      if (/优惠|折扣|开业|活动|套餐|价格|限时/.test(text)) return Math.max(0, shotOptions.length - 2);
      if (/招牌|主打|产品|菜品|商品|服务|特色/.test(text)) return Math.min(2, shotOptions.length - 1);
      if (/门头|门店|环境|装修|入口/.test(text)) return 0;
      return Math.min(container.children.length, shotOptions.length - 1);
    };
    unique.forEach((text, index) => {
      const card = document.createElement('div');
      card.className = 'xzw-requirement';
      const label = document.createElement('label');
      label.textContent = '商家要求 ' + (index + 1) + (/(必须|务必|一定|重点|突出|不要|禁止)/.test(text) ? ' · 重点核对' : '');
      const textarea = document.createElement('textarea');
      textarea.className = 'xzw-requirement-text';
      textarea.value = text;
      textarea.maxLength = 300;
      const select = document.createElement('select');
      select.className = 'xzw-requirement-shot';
      shotOptions.forEach((shot, shotIndex) => {
        const option = document.createElement('option');
        option.value = String(shotIndex);
        option.textContent = '安排到镜头 ' + (shotIndex + 1) + ' · ' + shot.role;
        select.appendChild(option);
      });
      select.value = String(Math.min(classify(text), shotOptions.length - 1));
      const confirmation = document.createElement('label');
      confirmation.className = 'xzw-check';
      const confirmed = document.createElement('input');
      confirmed.type = 'checkbox';
      confirmed.className = 'xzw-requirement-confirmed';
      const confirmationText = document.createElement('span');
      confirmationText.textContent = isRestrictionRequirement(text)
        ? '已核对这条限制；系统不会自动审查画面，请人工确保素材不违反（不会作为字幕）'
        : '已核对这条要求，内容准确且可以用于宣传';
      confirmation.append(confirmed, confirmationText);
      textarea.addEventListener('input', () => {
        // Editing a previously confirmed merchant fact invalidates that approval.
        // Require a fresh human check before the changed wording can enter a video.
        confirmed.checked = false;
        invalidateProductionPreview();
      });
      select.addEventListener('change', invalidateProductionPreview);
      confirmed.addEventListener('change', invalidateProductionPreview);
      card.append(label, textarea, select, confirmation);
      container.appendChild(card);
    });
    container.dataset.sourceText = source;
    container.dataset.omittedCount = String(stats.omitted);
    setStatus('已拆出 ' + unique.length + ' 条商家要求。制作清单是可选辅助项；你可以核对并调整镜头，也可以直接继续自动编排。' + (stats.omitted ? '\\n注意：文档还有 ' + stats.omitted + ' 条未显示，建议分批核对，避免遗漏。' : ''));
  });
  $('xzw-industry').addEventListener('change', () => {
    renderTemplateGuide();
    renderMediaMapping();
    invalidateProductionPreview();
  });
  ['xzw-shop','xzw-product','xzw-address','xzw-offer','xzw-copy','xzw-brief','xzw-style','xzw-length','xzw-ratio'].forEach(id => {
    $(id).addEventListener('input', invalidateProductionPreview);
    $(id).addEventListener('change', invalidateProductionPreview);
  });
  $('xzw-brief-file').addEventListener('change', async () => {
    const file = $('xzw-brief-file').files?.[0];
    if (!file) return;
    // Document extraction is asynchronous; invalidate the previous brief now,
    // not only after the extracted text is eventually written into the field.
    invalidateProductionPreview();
    $('xzw-brief-status').textContent = '正在读取文档…';
    try {
      const text = await extractMerchantDocumentText(file);
      $('xzw-brief').value = text;
      invalidateProductionPreview();
      $('xzw-brief-status').textContent = '已读取：' + file.name + ' · ' + text.length + ' 个字符。请核对文字后，再点击“拆解成制作清单”。';
      setStatus('商家需求文档已读取。生成时会把这些要求与门店资料、图片和视频一起编排。');
    } catch (error) {
      $('xzw-brief-status').textContent = error?.message || '文档读取失败';
      setStatus('文档读取失败：' + (error?.message || '未知错误'));
    }
  });

  function getMerchantContentPoints(profile) {
    const fromCards = Array.from($('xzw-requirements').querySelectorAll('.xzw-requirement'))
      .map(card => card.querySelector('.xzw-requirement-text')?.value.trim() || '').filter(Boolean);
    const fromBrief = splitMerchantRequirements(profile.brief || '', 16);
    const fromCopy = String(profile.copy || '').split(/[\n。！？!?；;]+/).map(item => item.trim()).filter(Boolean);
    return [...new Set([...fromCards, ...fromBrief, ...fromCopy])]
      .filter(item => !isRestrictionRequirement(item)).slice(0, 16);
  }

  let narrationDraftOmittedLines = 0;
  let narrationDraftTruncated = false;

  function makeScript(profile) {
    const shop = String(profile.shop || '').trim();
    const product = String(profile.product || '').trim();
    const offer = String(profile.offer || '').trim();
    const address = String(profile.address || '').trim();
    let intro = '';
    if (profile.style === '高级质感') intro = shop ? '镜头慢慢展开，带你认识' + shop + '。' : '镜头慢慢展开，带你看看本次商家实拍。';
    else if (profile.style === '活泼种草') intro = shop ? '今天来看看' + shop + '。' : '今天来看看这组商家实拍。';
    else if (profile.style === '促销转化' && offer) intro = '商家提供的活动信息：' + offer + '。';
    else intro = shop ? '今天带你了解' + shop + '。' : '跟着镜头，了解商家现场。';
    const lines = prioritizeMerchantNarrationLines({
      intro,
      product: product ? (shop ? shop + '主打' : '本次重点介绍') + product + '。' : '',
      offer: offer && profile.style !== '促销转化' ? '商家提供的活动信息：' + offer + '。' : '',
      address: address ? '门店地址：' + address + '。' : '',
      contentPoints: getMerchantContentPoints(profile),
      disclaimer: '具体产品信息、价格及活动规则，请以商家实际说明为准。'
    });
    const limited = limitNarrationLines(lines, 480);
    narrationDraftOmittedLines = limited.omittedLines;
    narrationDraftTruncated = limited.truncated;
    return limited.lines;
  }

  function makeCaptions(profile, shotCount) {
    const plans = activeAiShotPlan || getMerchantShotPlan(profile.industry, shotCount);
    const byShot = new Map();
    Array.from($('xzw-requirements').querySelectorAll('.xzw-requirement')).forEach(card => {
      const text = card.querySelector('.xzw-requirement-text')?.value.trim();
      const shot = Number(card.querySelector('.xzw-requirement-shot')?.value);
      if (!text || isRestrictionRequirement(text) || !Number.isInteger(shot)) return;
      const current = byShot.get(shot) || [];
      current.push(text);
      byShot.set(shot, current);
    });
    const copyPoints = [...new Set([
      ...String(profile.copy || '').split(/[\n。！？!?；;]+/),
      ...splitMerchantRequirements(profile.brief || '', 16)
    ].map(item => item.trim()).filter(item => item && !isRestrictionRequirement(item)))];
    const copyByShot = new Map();
    copyPoints.forEach((point, pointIndex) => {
      const shotIndex = Math.min(shotCount - 1, Math.floor(pointIndex * shotCount / Math.max(1, copyPoints.length)));
      const current = copyByShot.get(shotIndex) || [];
      current.push(point);
      copyByShot.set(shotIndex, current);
    });
    return plans.map((plan, index) => {
      const assigned = [ ...(copyByShot.get(index) || []), ...(byShot.get(index) || []) ];
      const caption = mergeCaptionRequirements('', assigned) || plan.caption;
      const chars = Array.from(caption);
      return chars.length > 48 ? chars.slice(0, 47).join('') + '…' : caption;
    });
  }

  $('xzw-build-preview').addEventListener('click', () => {
    setStatus('正在检查素材和商家文案……');
    try {
    const files = orderedMediaFiles;
    const requirements = Array.from($('xzw-requirements').querySelectorAll('.xzw-requirement'));
    const issues = [];
    if (!files.length) issues.push('还没有选择照片或视频素材');
    if (files.length > 8) issues.push('素材超过手机首版每次8个的限制');
    const briefText = $('xzw-brief').value.trim();
    // The merchant's pasted copy is sufficient to produce a first draft.
    // Requirement extraction is an optional review aid, never a mandatory setup step.
    const assignments = getMediaAssignments();
    if (assignments.length !== files.length || assignments.some(item => !Number.isInteger(item.shotIndex) || item.shotIndex < 0)) issues.push('有素材未能自动安排镜头，请检查素材列表');
    const plans = roleOptions();
    const requirementLines = requirements.map((card, index) => {
      const text = card.querySelector('.xzw-requirement-text')?.value.trim() || '';
      const shot = Number(card.querySelector('.xzw-requirement-shot')?.value);
      return { text, shot, index, restriction: isRestrictionRequirement(text) };
    });
    const mediaLines = files.map((file, index) => {
      const shotIndex = assignments[index]?.shotIndex;
      return file.name + (Number.isInteger(shotIndex) ? ' → 镜头 ' + (shotIndex + 1) + ' · ' + (plans[shotIndex]?.role || '待确认') : ' → 待确认镜头用途');
    });
    const targetSeconds = Number($('xzw-length').value) || 30;
    const ratio = $('xzw-ratio').value;
    const box = $('xzw-production-preview');
    box.innerHTML = '';
    const panel = document.createElement('section');
    panel.className = 'xzw-preview';
    const heading = document.createElement('h4');
    heading.textContent = issues.length ? '制作检查：发现 ' + issues.length + ' 项待处理' : '制作预览：所有必检项目已确认';
    const status = document.createElement('p');
    status.className = 'xzw-note';
    status.textContent = '预计时长约 ' + targetSeconds + ' 秒 · 画幅 ' + ratio + ' · ' + files.length + ' 个素材 · ' + requirements.length + ' 条商家要求';
    const list = document.createElement('ul');
    const requirementPreviewLines = requirementLines.map(item =>
      (item.restriction ? '制作限制（不会显示为字幕）' : '宣传要求') + ' → 镜头 ' + (item.shot + 1) + '：' + item.text
    );
    [...(issues.length ? issues.map(item => '待处理：' + item) : ['素材和商家要求检查通过']), ...mediaLines, ...requirementPreviewLines].forEach(line => {
      const li = document.createElement('li'); li.textContent = line; list.appendChild(li);
    });
    const facts = document.createElement('p');
    facts.className = 'xzw-note';
    facts.textContent = '请核对店名、地址、价格、优惠有效期等事实；商家要求清单属于可选辅助核对，不填写也能制作。系统不会自动识别画面是否违规，请人工检查素材。本预览不替商家证明宣传信息真实。';
    panel.append(heading, status, list, facts);
    box.appendChild(panel);
    productionPreviewReady = issues.length === 0;
    setStatus(productionPreviewReady ? '制作预览已通过检查。确认无误后，可以点击“确认后自动编排”。' : '请先处理上方待处理项目，再重新生成制作预览。');
    if (issues.length) box.scrollIntoView?.({ behavior: 'smooth', block: 'nearest' });
    } catch (error) {
      productionPreviewReady = false;
      setStatus('制作预览检查失败：' + (error?.message || '未知错误') + '。请刷新页面后重试。');
      console.error('[小智视频] 制作预览检查失败', error);
    }
  });
  $('xzw-generate').addEventListener('click', async () => {
    setStatus('已收到自动编排指令，正在检查素材……');
    const files = orderedMediaFiles;
    const profile = readProfile();
    if (!productionPreviewReady) {
      // Run the same safety checks automatically so the merchant's normal path
      // is one click: upload materials, add copy, then make the video.
      $('xzw-build-preview').click();
      if (!productionPreviewReady) return;
    }
    if (!files.length) { setStatus('请先上传至少一张照片或一段视频。'); return; }
    if (files.length > 8) { setStatus('首版手机模式每次最多8个素材，建议先挑最能展示门店的素材。'); return; }
    const totalBytes = files.reduce((n, f) => n + f.size, 0);
    if (totalBytes > 160 * 1024 * 1024 || files.some(f => f.size > 40 * 1024 * 1024)) {
      setStatus('素材总量请控制在160MB以内，单个文件不超过40MB，以免手机浏览器内存不足。'); return;
    }
    if (composition.clips.length && !window.confirm('开始新的视频编排会清空当前编辑器时间线。确定继续吗？')) return;

    const ratio = $('xzw-ratio').value;
    const dims = { '9:16':[720,1280], '4:5':[720,900], '1:1':[720,720], '16:9':[1280,720] }[ratio];
    const targetSeconds = Number(profile.length) || 30;
    const perShot = Math.max(2.5, targetSeconds / files.length);
    if (!$('xzw-narration').value.trim()) {
      const draft = makeScript(profile);
      $('xzw-narration').value = draft.join('\n');
    }
    // Captions are generated independently from the narration field: a merchant
    // may paste their own voiceover while still expecting on-screen copy from
    // the shop brief. Never leave the timeline with generic captions by default.
    if (!captionsManuallyEdited) {
      // Refresh auto-generated captions from the current merchant profile and copy.
      // Preserve the textarea only when the merchant has deliberately edited it.
      $('xzw-captions').value = makeCaptions(profile, files.length).join('\n');
    }
    const script = $('xzw-narration').value.trim().split(/[。！？!?；;\n]+/).map(s=>s.trim()).filter(Boolean);
    const customCaptions = $('xzw-captions').value.trim().split(/\n+/).map(s=>s.trim()).filter(Boolean);
    const shotPlan = roleOptions();
    const mediaAssignments = getMediaAssignments();
    const orderedAssignments = orderMerchantMediaAssignments(mediaAssignments);
    const captions = customCaptions.length ? customCaptions : shotPlan.map(item => item.caption);
    const requirementCards = Array.from($('xzw-requirements').querySelectorAll('.xzw-requirement'));
    const requirementsByShot = new Map();
    requirementCards.forEach(card => {
      const text = card.querySelector('.xzw-requirement-text')?.value.trim();
      const shotIndex = Number(card.querySelector('.xzw-requirement-shot')?.value);
      if (!text || !Number.isInteger(shotIndex) || shotIndex < 0) return;
      // Negative instructions are production constraints, never on-screen captions.
      if (isRestrictionRequirement(text)) return;
      const list = requirementsByShot.get(shotIndex) || [];
      list.push(text);
      requirementsByShot.set(shotIndex, list);
    });
    const textTrack = composition.tracks.find(t => t.type === 'text');
    let musicFile = $('xzw-music').files?.[0];
    const voiceFile = $('xzw-voice').files?.[0] || pendingVoiceFile;
    const audioFiles = [musicFile, voiceFile].filter(Boolean);
    const audioBytes = audioFiles.reduce((total, file) => total + file.size, 0);
    const maxAudioFileBytes = 40 * 1024 * 1024;
    if (audioFiles.some(file => !file.size || file.size > maxAudioFileBytes) || audioBytes > 60 * 1024 * 1024) {
      setStatus('配乐和配音文件请分别控制在40MB以内、合计不超过60MB。手机首测建议使用较短的MP3或WAV文件，避免导出时占用过多内存。');
      return;
    }

    const readVolumePercent = (id, fallback) => {
      const value = Number($(id).value);
      return Number.isFinite(value) ? Math.min(150, Math.max(0, value)) / 100 : fallback;
    };
    const audioMix = getMerchantAudioMix({
      hasVoice: Boolean(voiceFile),
      keepOriginalAudio: $('xzw-original-audio').checked,
      musicVolume: readVolumePercent('xzw-music-volume', null),
      voiceVolume: readVolumePercent('xzw-voice-volume', 1),
      videoVolume: readVolumePercent('xzw-video-volume', 0.12)
    });
    const generationVersion = productionGeneration;
    const generationRun = {};
    activeProductionRun = generationRun;
    const assertGenerationCurrent = () => {
      if (generationVersion !== productionGeneration) {
        throw new Error('制作过程中商家资料或素材发生变化，已停止旧任务。请重新确认后生成。');
      }
    };
    $('xzw-generate').disabled = true;
    $('xzw-shots').innerHTML = '';
    setStatus('正在准备画布并导入素材，请不要关闭页面……');
    try {
      // The user confirmed replacing the current timeline. Release its temporary
      // object URLs before clearing clips so repeated workflows do not leak memory.
      if (releaseMediaUrls) releaseMediaUrls();
      composition.clear();
      composition.setDimensions(dims[0], dims[1]);
      const exportWidth = document.getElementById('export-width');
      const exportHeight = document.getElementById('export-height');
      if (exportWidth) exportWidth.value = String(dims[0]);
      if (exportHeight) exportHeight.value = String(dims[1]);
      let cursor = 0;
      const shots = [];
      const visualClips = [];
      const subtitleClips = [];
      for (let i = 0; i < orderedAssignments.length && cursor < targetSeconds; i++) {
        const assignment = orderedAssignments[i];
        const file = files[assignment.fileIndex];
        if (!file) throw new Error('素材镜头排序异常，请重新检查素材匹配');
        const assignedShotIndex = assignment.shotIndex;
        const assignedShot = shotPlan[assignedShotIndex] || shotPlan[i];
        setStatus((file.type?.startsWith('image/') || /\\.(jpe?g|png|webp|gif|avif)$/i.test(file.name)
          ? '正在读取照片 ' : '正在读取视频 ') + (i + 1) + '/' + orderedAssignments.length + '：' + file.name + '。手机正在解码素材，请保持页面打开……');
        const clip = await mediaManager.importFile(file, { startTime: cursor });
        assertGenerationCurrent();
        if (!clip) throw new Error('素材读取失败或超时：' + file.name + '。请尝试单独上传这份素材，确认是否为该文件导致。');
        // Importer may move a clip forward to avoid overlapping its original full-length
        // duration. The workflow has its own sequential shot schedule, so restore the
        // requested cursor before applying the shorter shot duration.
        clip.startTime = cursor;
        const shotDuration = getMerchantShotDuration({ plannedDuration: Number(assignedShot?.durationSeconds) || perShot, remainingDuration: targetSeconds - cursor, isVideo: clip.type === 'video', mediaDuration: clip.duration });
        if (!shotDuration) throw new Error('视频“' + file.name + '”的有效时长无法识别，请换一个正常的视频文件');
        clip.duration = shotDuration;
        clip.trimEnd = (clip.trimStart || 0) + shotDuration;
        // Fill the whole output frame while preserving the source aspect ratio via centered crop.
        // This avoids small, floating photos and black side bars in vertical merchant videos.
        clip.x = 0;
        clip.y = 0;
        clip.width = composition.width;
        clip.height = composition.height;
        clip.fit = 'contain';
        if (clip.type === 'video') {
          // Keep camera audio off by default so narration and licensed music remain clear.
          clip.volume = audioMix.video;
        }
        if (clip.type === 'image') {
          // Subtle Ken Burns motion: alternate horizontal/vertical pans and
          // gentle push-ins/pull-backs without aggressively cropping shop details.
          clip.keyframes = getPhotoMotionKeyframes(
            i, composition.width, composition.height, clip.startTime, shotDuration
          );
        }
        const fade = Math.min(0.45, shotDuration / 4);
        visualClips.push(clip);

        const baseCaption = getMerchantCaptionForShot(captions, assignedShotIndex, assignedShot?.caption || shotPlan[i]?.caption, profile.shop || '到店体验，发现更多精彩');
        const assignedRequirements = requirementsByShot.get(assignedShotIndex) || [];
        // Requirement text may already be present in the generated caption list.
        // Add only missing items so merchant instructions never appear twice.
        const caption = limitMerchantCaption(mergeCaptionRequirements(baseCaption, assignedRequirements));
        if (textTrack) {
          const subtitleClip = composition.addClip({
            trackId: textTrack.id, type: 'text', name: '字幕 ' + (i + 1),
            text: caption, startTime: cursor, duration: shotDuration,
            ...getSubtitleSafeLayout(composition.width, composition.height),
            fontSize: getSubtitleFontSize(caption, composition.width),
            fontFamily: 'Noto Sans CJK SC', fontWeight: 'bold', color: '#ffffff',
            bgColor: $('xzw-subtitle').value === 'clean' ? 'rgba(0,0,0,0.24)' : 'rgba(0,0,0,0.58)',
            textAlign: 'center'
          });
          subtitleClip.startTime = cursor;
          subtitleClips.push(subtitleClip);
        }
        shots.push({name:file.name,role:assignedShot?.role || '门店展示',caption,start:cursor,duration:shotDuration});
        cursor += shotDuration;
        onCompositionChanged();
      }
      // Fade the entire sequence only at its outer edges. Internal shot cuts
      // remain opaque, avoiding a brief black flash between consecutive clips.
      for (const [index, clip] of visualClips.entries()) {
        const opacity = getSequenceEdgeOpacity(index, visualClips.length, clip.startTime, clip.duration, 0.4);
        if (opacity) clip.keyframes = { ...(clip.keyframes || {}), opacity };
      }
      for (const [index, clip] of subtitleClips.entries()) {
        const opacity = getSequenceEdgeOpacity(index, subtitleClips.length, clip.startTime, clip.duration, 0.4);
        if (opacity) clip.keyframes = { ...(clip.keyframes || {}), opacity };
      }

      // Narration belongs to the main merchant story; the branded end card is a
      // visual/music outro and should not create a false missing-voice warning.
      const narrationDuration = cursor;
      // Optional branded end card: use only details the merchant supplied.
      if (activeAiCta && !$('xzw-cta').value.trim()) $('xzw-cta').value = activeAiCta;
    const outroText = $('xzw-branded-outro').checked ? buildMerchantOutroText(profile) : null;
      if (outroText && textTrack) {
        const outroDuration = 2.8;
        const outro = composition.addClip({
          trackId: textTrack.id, type: 'text', name: '商家品牌片尾',
          text: outroText, startTime: cursor, duration: outroDuration,
          x: Math.round(composition.width * 0.08),
          y: Math.round(composition.height * 0.25),
          width: Math.round(composition.width * 0.84),
          height: Math.round(composition.height * 0.5),
          fontSize: Math.max(30, Math.round(composition.width * 0.055)),
          fontFamily: 'Noto Sans CJK SC', fontWeight: 'bold', color: '#ffffff',
          bgColor: 'rgba(15,18,35,0.9)', textAlign: 'center'
        });
        outro.startTime = cursor;
        outro.keyframes = { opacity: [
          { time: cursor, value: 0, easing: 'easeOut' },
          { time: cursor + 0.35, value: 1, easing: 'easeInOut' },
          { time: cursor + outroDuration - 0.3, value: 1, easing: 'easeInOut' },
          { time: cursor + outroDuration, value: 0, easing: 'easeIn' }
        ]};
        cursor += outroDuration;
      }

      let usingDefaultMusic = false;
      if (!musicFile) {
        setStatus('正在本机生成原创轻音乐……');
        try {
          musicFile = await createDefaultMusicFile();
          assertGenerationCurrent();
          usingDefaultMusic = Boolean(musicFile);
        } catch (musicError) {
          // A stale-generation error is not a recoverable music failure. Let
          // the outer transaction abort and clear its partial timeline.
          if (generationVersion !== productionGeneration) throw musicError;
          console.warn('[小智商家短视频] 内置配乐生成失败，将保留无配乐成片能力', musicError);
        }
      }
      if (musicFile) {
        const music = await mediaManager.importFile(musicFile, { startTime: 0, trackIndex: 4 });
        assertGenerationCurrent();
        if (!music) throw new Error('背景音乐导入失败：' + musicFile.name + '。请检查文件格式，建议使用 MP3 或 WAV。');
        music.volume = audioMix.music;
        music.loop = true;
        if (music.element) music.element.loop = true;
        // The timeline duration represents the required music bed length.
        // Export and preview loop the source until the merchant video ends.
        music.duration = cursor;
        music.trimEnd = (music.trimStart || 0) + music.duration;
        music.keyframes = { volume: getAudioFadeKeyframes(music.duration, audioMix.music, 1.2, 1.2) };
      }
      let voiceSourceDuration = null;
      if (voiceFile) {
        const voice = await mediaManager.importFile(voiceFile, { startTime: 0, trackIndex: 5 });
        assertGenerationCurrent();
        if (!voice) throw new Error('中文配音导入失败：' + voiceFile.name + '。请检查文件格式，建议使用 MP3 或 WAV。');
        voice.volume = audioMix.voice;
        voiceSourceDuration = voice.duration;
        voice.duration = getVoiceClipDuration(voice.duration, narrationDuration);
        voice.trimEnd = (voice.trimStart || 0) + voice.duration;
        voice.keyframes = { volume: getAudioFadeKeyframes(voice.duration, audioMix.voice, 0.18, 0.18) };
      }
      onCompositionChanged();
      canvasPreview.setCurrentTime(0);
      saveProfile();
      const missingAudio = [];
      if (!voiceFile) missingAudio.push('尚未添加配音');
      if (!musicFile) missingAudio.push('尚未添加背景音乐');
      const durationNote = cursor < targetSeconds - 0.5
        ? '\n说明：当前素材实际可用时长约 ' + cursor.toFixed(1) + ' 秒，短于目标 ' + targetSeconds + ' 秒。视频素材保持原速，不会为了凑时长而强行慢放或重复画面。'
        : '';
      const voiceDurationNote = voiceFile ? getVoiceCoverageNote(voiceSourceDuration, narrationDuration) : '';
      setStatus('完成：已编排 ' + shots.length + ' 个镜头' + (musicFile ? (usingDefaultMusic ? '、内置原创轻音乐' : '、背景音乐') : '') + (voiceFile ? '、配音' : '') + '。现在可以播放预览；如需修改，可在时间线上调整字幕和镜头。' + durationNote + (voiceDurationNote ? '\n配音检查：' + voiceDurationNote : '') + (narrationDraftOmittedLines || narrationDraftTruncated ? '\n提醒：配音稿为适配手机合成长度已精简，请核对旁白；完整商家要求仍保留在镜头清单。' : '') + (missingAudio.length ? '\n提醒：' + missingAudio.join('、') + '，导出前可返回上方补充音频。' : ''));

      const restrictions = requirementCards.map(card => card.querySelector('.xzw-requirement-text')?.value.trim() || '').filter(isRestrictionRequirement);
      $('xzw-shots').innerHTML = '<h3 style="font-size:14px;margin:14px 0 6px">镜头清单 · 已落实商家要求</h3>' +
        shots.map((s,i) => '<div class="xzw-shot"><span class="xzw-badge">镜头 '+(i+1)+'</span> '+escapeHtml(s.name)+' · '+s.duration.toFixed(1)+'秒<br><small>'+escapeHtml(s.caption)+'</small></div>').join('') +
        (restrictions.length ? '<div class="xzw-section"><strong>拍摄注意事项（不会作为字幕显示）</strong>' + restrictions.map(item => '<p class="xzw-note">• '+escapeHtml(item)+'</p>').join('') + '</div>' : '') +
        (requirementCards.length ? '<p class="xzw-note">本次检查了 '+requirementCards.length+' 条商家要求。请预览视频，检查字幕是否完整清晰。</p>' : '');
    } catch (error) {
      console.error('[小智商家短视频]', error);
      // A failed or cancelled run may clean up only the timeline it still owns.
      // This prevents a late async import from erasing a newer production attempt.
      if (activeProductionRun === generationRun) {
        if (releaseMediaUrls) releaseMediaUrls();
        composition.clear();
        onCompositionChanged();
        canvasPreview.setCurrentTime(0);
        $('xzw-shots').innerHTML = '';
        setStatus(getMerchantWorkflowErrorMessage(error));
      }
    } finally {
      if (activeProductionRun === generationRun) {
        activeProductionRun = null;
        productionPreviewReady = false;
        $('xzw-generate').disabled = false;
      }
    }
  });

  $('xzw-export').addEventListener('click', () => {
    const readiness = getMerchantExportReadiness(composition);
    if (!readiness.ready) {
      setStatus(readiness.reason);
      $('xzw-generate').scrollIntoView?.({ behavior: 'smooth', block: 'center' });
      return;
    }
    const preset = $('xzw-export-preset').value;
    const fps = document.getElementById('export-fps');
    const quality = document.getElementById('export-quality');
    if (fps) fps.value = preset === 'clear' ? '30' : '24';
    if (quality) quality.value = preset === 'clear' ? 'high' : 'medium';
    closeWorkflow();
    onExport();
  });
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, ch => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
}
