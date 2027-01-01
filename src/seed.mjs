import { withTransaction } from './database.mjs';
import { hashPassword, isbn13FromBody, validatePassword } from './security.mjs';
import { addDays, DAY_MS, dateTimeStringInTimeZone } from './time.mjs';
import { CATEGORY_META, ROLE_LABELS } from './constants.mjs';
import { writeDefaultSettings } from './settings.mjs';
import { createNotification, notifyStaff } from './notifications.mjs';
import { logAudit, SYSTEM_ACTOR } from './audit.mjs';

const BOOKS = [
  ['活着', '余华', '文学', '作家出版社', 2012, 5, 39.5, '以福贵的一生为线索，讲述普通人在时代起伏中承受苦难、守护亲情与尊严的故事。语言克制，余味深长。'],
  ['平凡的世界（全三册）', '路遥', '文学', '北京十月文艺出版社', 2017, 4, 108, '以孙少安、孙少平兄弟的成长为线索，描绘普通青年在城乡变迁中的奋斗、爱情与选择。'],
  ['围城', '钱锺书', '文学', '人民文学出版社', 1991, 4, 39, '一部机智而辛辣的现代小说，以方鸿渐的经历写出知识分子的困境，也写尽婚姻与人性的微妙。'],
  ['朝花夕拾', '鲁迅', '文学', '人民文学出版社', 2006, 4, 28, '鲁迅回忆少年与青年时期生活经历的散文集，既有温情的故乡记忆，也有犀利的现实思考。'],
  ['边城', '沈从文', '文学', '人民文学出版社', 2003, 3, 29, '以湘西小城茶峒为背景，讲述渡船少女翠翠与傩送之间朦胧而清澈的爱情，充满诗意与乡愁。'],
  ['我与地坛', '史铁生', '文学', '人民文学出版社', 2011, 3, 35, '史铁生在漫长思索中写下的生命散文，从一座古园出发，追问苦难、亲情、写作与存在的意义。'],
  ['百年孤独', '[哥伦比亚] 加西亚·马尔克斯', '文学', '南海出版公司', 2017, 4, 55, '布恩迪亚家族七代人的传奇，在魔幻与现实交织的马孔多小镇上，映照拉丁美洲的百年历史。'],
  ['小王子', '[法] 圣埃克苏佩里', '文学', '人民文学出版社', 2003, 3, 22, '一个来自 B612 星球的小王子，在星际旅行中遇见各种大人，也让我们重新理解爱、责任与告别。'],
  ['月亮与六便士', '[英] 毛姆', '文学', '上海译文出版社', 2015, 3, 42, '证券经纪人思特里克兰德突然抛下安稳生活，远走他乡追逐绘画梦想。理想与现实的张力贯穿全书。'],
  ['瓦尔登湖', '[美] 梭罗', '文学', '上海译文出版社', 2015, 3, 45, '梭罗在瓦尔登湖畔独居两年的生活记录，以简朴的日常观察自然，也反思现代人的欲望与生活方式。'],
  ['三体', '刘慈欣', '文学', '重庆出版社', 2008, 3, 23, '一次来自宇宙深处的信号改变人类命运。宏大的科幻想象、冷静的文明思辨与扣人心弦的悬念在其中交汇。'],
  ['白夜行', '[日] 东野圭吾', '文学', '南海出版公司', 2013, 3, 39.5, '一桩尘封的命案牵出长达十九年的命运纠缠。两个看似毫无交集的人，在各自的白夜里前行。'],
  ['解忧杂货店', '[日] 东野圭吾', '文学', '南海出版公司', 2014, 4, 39.5, '深夜的杂货店能收到来自过去的烦恼咨询信。几个素不相识的人，因温柔的回应而彼此照亮。'],
  ['1984', '[英] 乔治·奥威尔', '文学', '北京十月文艺出版社', 2017, 3, 45, '在无处不在的监视与语言重塑中，温斯顿试图守住记忆与真实。一部关于权力、自由与真相的经典。'],
  ['红楼梦', '曹雪芹', '文学', '人民文学出版社', 2008, 4, 59.7, '以贾府盛衰和宝黛爱情为主线，展现封建社会的人情百态。诗词、器物与人物交织出一幅时代长卷。'],
  ['史记', '司马迁', '历史', '中华书局', 2014, 2, 98, '从黄帝到汉武帝时代的纪传体通史。本纪、世家、列传与书表相互映照，既是史学经典，也是文学杰作。'],
  ['万历十五年', '黄仁宇', '历史', '生活·读书·新知三联书店', 1997, 4, 28, '从看似平淡的万历十五年起笔，以人物与制度的互动透视明代政治结构，呈现大历史观。'],
  ['人类简史', '[以] 尤瓦尔·赫拉利', '历史', '中信出版社', 2017, 4, 68, '从认知革命、农业革命到科学革命，作者以跨学科视角梳理智人如何走到今天，并追问幸福的含义。'],
  ['中国通史', '吕思勉', '历史', '中华书局', 2015, 2, 52, '吕思勉以清晰简练的笔法梳理中国历史脉络，从制度、经济、文化多方面呈现传统社会的演变。'],
  ['枪炮、病菌与钢铁', '[美] 贾雷德·戴蒙德', '历史', '中信出版社', 2016, 3, 78, '为什么不同大陆的人类社会走向不同道路？作者从地理、生态与物种分布出发，给出宏观解释。'],
  ['明朝那些事儿（第一部）', '当年明月', '历史', '中国友谊出版公司', 2006, 2, 28, '从朱元璋的出身写起，以通俗生动的笔法讲述明朝开国历程，让严肃历史变得可亲可读。'],
  ['论语', '孔子及弟子', '哲学', '中华书局', 2006, 4, 29, '记录孔子及其弟子言行的语录体经典，围绕仁、礼、学与君子之道，影响中国思想两千余年。'],
  ['道德经', '老子', '哲学', '中华书局', 2008, 3, 26, '以五千余言阐述道法自然、无为而治与柔弱胜刚强的智慧，是中国古代哲学的重要源头。'],
  ['沉思录', '[古罗马] 马可·奥勒留', '哲学', '中央编译出版社', 2008, 3, 32, '罗马皇帝写给自己的精神札记，在动荡生活中思考自省、节制、责任与内心的宁静。'],
  ['苏菲的世界', '[挪威] 乔斯坦·贾德', '哲学', '作家出版社', 2007, 3, 48, '少女苏菲不断收到神秘来信，由此走进从古希腊到现代的哲学史。小说与哲学导论巧妙相融。'],
  ['中国哲学简史', '冯友兰', '哲学', '北京大学出版社', 2013, 3, 45, '冯友兰以简明的线索梳理中国哲学的发展，从先秦诸子讲到近现代思想，适合作为入门读物。'],
  ['乡土中国', '费孝通', '社会科学', '生活·读书·新知三联书店', 2013, 3, 36, '费孝通以“差序格局”“礼治秩序”等概念分析中国基层社会的结构与运行，是理解乡土社会的经典。'],
  ['社会契约论', '[法] 卢梭', '社会科学', '商务印书馆', 2011, 2, 42, '卢梭围绕主权、公意与自由，讨论国家权力如何获得正当性，深刻影响了现代政治思想。'],
  ['乌合之众', '[法] 古斯塔夫·勒庞', '社会科学', '中央编译出版社', 2014, 3, 38, '自上而下观察群体心理，分析个体在群体中如何失去判断、被情绪与暗示裹挟。观点尖锐，值得辨析。'],
  ['社会学的想象力', '[美] C. 赖特·米尔斯', '社会科学', '生活·读书·新知三联书店', 2016, 2, 49, '米尔斯倡导把个人困扰放到社会结构中理解，并提出“社会学想象力”，是社会学入门的重要读物。'],
  ['算法导论', '[美] 托马斯·科尔曼 等', '计算机', '机械工业出版社', 2012, 3, 128, '系统讲解算法设计与分析的经典教材，覆盖排序、图算法、动态规划、贪心策略与复杂度理论。'],
  ['深入理解计算机系统', '[美] 兰德尔·布莱恩特 / 大卫·奥哈拉伦', '计算机', '机械工业出版社', 2016, 4, 139, '从程序员视角贯穿硬件与软件，讲解数据表示、汇编、存储层次、链接、异常控制流与并发。'],
  ['代码整洁之道', '[美] 罗伯特·马丁', '计算机', '人民邮电出版社', 2010, 3, 59, '从命名、函数、注释到错误处理，作者用大量示例说明如何写出清晰、可维护、经得起时间检验的代码。'],
  ['JavaScript高级程序设计', '[美] 马特·弗里斯比', '计算机', '人民邮电出版社', 2020, 3, 129, '全面讲解 JavaScript 语言核心、浏览器对象模型、事件机制与现代前端开发实践。'],
  ['数据库系统概念', '[美] 亚伯拉罕·西尔伯沙茨 等', '计算机', '机械工业出版社', 2012, 3, 99, '从关系模型、SQL 到事务处理与查询优化，系统介绍数据库系统的原理、设计与实现基础。'],
  ['人工智能：一种现代的方法', '[美] 斯图尔特·罗素 / 彼得·诺维格', '计算机', '清华大学出版社', 2013, 2, 128, '以“智能体”为统一视角，覆盖搜索、知识表示、机器学习、自然语言处理与机器人等主题。'],
  ['时间简史', '[英] 史蒂芬·霍金', '自然科学', '湖南科学技术出版社', 2010, 3, 45, '从宇宙大爆炸到黑洞蒸发，霍金用通俗语言介绍现代宇宙学的重要问题，带领读者理解时间与空间。'],
  ['物种起源', '[英] 查尔斯·达尔文', '自然科学', '商务印书馆', 2009, 2, 48, '达尔文通过大量观察提出自然选择学说，系统论证物种如何演化，改变了人类认识生命世界的方式。'],
  ['昆虫记', '[法] 让-亨利·法布尔', '自然科学', '人民文学出版社', 2010, 3, 32, '法布尔以诗意的观察记录昆虫的习性与本能，把严谨的自然观察写成引人入胜的生命故事。'],
  ['数学之美', '吴军', '自然科学', '人民邮电出版社', 2014, 3, 59, '从搜索引擎、语音识别到自然语言处理，作者讲述数学如何支撑现代信息技术，让抽象概念变得可感。'],
  ['艺术的故事', '[英] 贡布里希', '艺术设计', '广西美术出版社', 2015, 2, 280, '以清晰流畅的叙述串联西方艺术从史前到现代的发展，强调观看方式与时代趣味的变迁。'],
  ['写给大家看的设计书', '[美] 罗宾·威廉姆斯', '艺术设计', '人民邮电出版社', 2016, 3, 59, '通过亲密性、对齐、重复与对比四项基本原则，帮助非设计专业读者建立可靠的视觉表达方法。'],
  ['美的历程', '李泽厚', '艺术设计', '生活·读书·新知三联书店', 2009, 2, 49, '从远古图腾、青铜器到诗词与小说，李泽厚以宏观视野勾勒中国审美意识的历史脉络。'],
  ['经济学原理', '[美] 曼昆', '经济管理', '北京大学出版社', 2015, 3, 68, '以十大经济学原理为线索，用贴近日常的案例解释选择、市场、供求、政策与宏观经济运行。'],
  ['穷查理宝典', '[美] 彼得·考夫曼 编', '经济管理', '中信出版社', 2016, 2, 88, '收录查理·芒格的演讲与文章，展示多元思维模型、理性判断与长期主义在投资和生活中的应用。'],
  ['置身事内', '兰小欢', '经济管理', '上海人民出版社', 2021, 4, 65, '从地方政府的视角出发，解释中国经济运行中的土地、财政、产业与债务问题，兼具专业性与可读性。'],
  ['断舍离', '[日] 山下英子', '生活健康', '广西科学技术出版社', 2013, 3, 32, '从整理物品入手，重新审视人与物的关系，学习放下不需要、不合适、不舒服的东西。'],
  ['睡眠革命', '[英] 尼克·利特尔黑尔斯', '生活健康', '北京联合出版公司', 2017, 3, 45, '前职业运动睡眠教练提出以 90 分钟为单位的睡眠周期法，帮助读者改善作息与恢复精力。'],
  ['中国居民膳食指南（2022）', '中国营养学会', '生活健康', '人民卫生出版社', 2022, 2, 49, '依据营养科学证据给出平衡膳食准则与食物选择建议，是了解日常健康饮食的实用参考。'],
  ['如何阅读一本书', '[美] 莫提默·艾德勒 / 查尔斯·范多伦', '教育学习', '商务印书馆', 2004, 4, 48, '一本关于阅读方法的经典：从基础阅读、检视阅读到分析阅读与主题阅读，帮助你读得更深、更有体系。'],
  ['学习之道', '[美] 芭芭拉·奥克利', '教育学习', '机械工业出版社', 2016, 3, 39, '结合作者从数学困难到工程博士的经历，介绍专注与发散、组块、记忆和拖延管理的实用方法。'],
  ['刻意练习', '[瑞典] 安德斯·艾利克森 / 罗伯特·普尔', '教育学习', '机械工业出版社', 2016, 3, 49, '揭示专家级表现的训练规律：明确目标、即时反馈、走出舒适区，以及不断修正的心理表征。'],
  ['夏洛的网', '[美] E.B.怀特', '少儿读物', '上海译文出版社', 2014, 3, 29, '小猪威尔伯和蜘蛛夏洛之间真挚的友谊，温柔讲述生命、承诺与告别，是跨越年龄的经典童话。'],
  ['窗边的小豆豆', '[日] 黑柳彻子', '少儿读物', '南海出版公司', 2011, 3, 39.5, '小豆豆因淘气被退学后进入巴学园，在小林校长的理解和鼓励中，度过了一段自由而温暖的童年。'],
];

const DEMO_READERS = [
  ['reader01', '林知夏', 'reader01@mojuan.example', '13800001001'],
  ['reader02', '陈景行', 'reader02@mojuan.example', '13800001002'],
  ['reader03', '苏念', 'reader03@mojuan.example', '13800001003'],
  ['reader04', '周予安', 'reader04@mojuan.example', '13800001004'],
  ['reader05', '许嘉木', 'reader05@mojuan.example', '13800001005'],
  ['reader06', '沈听澜', 'reader06@mojuan.example', '13800001006'],
  ['reader07', '顾清和', 'reader07@mojuan.example', '13800001007'],
  ['reader08', '唐可心', 'reader08@mojuan.example', '13800001008'],
  ['reader09', '江亦辰', 'reader09@mojuan.example', '13800001009'],
  ['reader10', '宋晚晴', 'reader10@mojuan.example', '13800001010'],
];

const ACTIVE_SPECS = [
  { reader: 'reader01', title: '活着', daysAgo: 8 },
  { reader: 'reader01', title: '人类简史', daysAgo: 27 },
  { reader: 'reader02', title: '三体', daysAgo: 20 },
  { reader: 'reader02', title: '时间简史', daysAgo: 33 },
  { reader: 'reader03', title: '红楼梦', daysAgo: 24 },
  { reader: 'reader04', title: '算法导论', daysAgo: 38 },
  { reader: 'reader04', title: '代码整洁之道', daysAgo: 11 },
  { reader: 'reader05', title: '三体', daysAgo: 16 },
  { reader: 'reader06', title: '乡土中国', daysAgo: 28 },
  { reader: 'reader07', title: '百年孤独', daysAgo: 6 },
  { reader: 'reader08', title: '三体', daysAgo: 12 },
  { reader: 'reader09', title: '明朝那些事儿（第一部）', daysAgo: 25 },
  { reader: 'reader10', title: '明朝那些事儿（第一部）', daysAgo: 9 },
];

const ANNOUNCEMENTS = [
  {
    title: '欢迎使用墨卷图书馆',
    content:
      '墨卷图书馆现已开放图书检索、自助借阅、在线续借与预约排队服务。读者可使用账号登录，在“图书检索”中查看馆藏位置与可借状态。首次使用建议先完善个人资料并修改初始密码。',
    pinned: true,
    author: 'admin',
    daysAgo: 25,
  },
  {
    title: '新书上架｜冬季阅读书单',
    content:
      '本月新上架《置身事内》《睡眠革命》《数学之美》等图书，涵盖经济、生活与科技主题。新书位于各阅览区入口处的“本月推荐”专架，欢迎到馆借阅。',
    pinned: false,
    author: 'librarian',
    daysAgo: 5,
  },
  {
    title: '关于图书逾期与续借规则的说明',
    content:
      '每册图书默认借期 30 天，可续借 1 次，续借延长 15 天。图书逾期后将按每册每天 0.50 元计收逾期费；存在逾期未还、未缴罚金或预约排队时，续借将受到限制。请合理规划借阅时间。',
    pinned: false,
    author: 'librarian',
    daysAgo: 12,
  },
  {
    title: '周末读书会｜在经典里遇见冬天',
    content:
      '本周六下午 15:00，二楼阅读共享空间将举办周末读书会，主题为“重读经典：我们为什么还需要小说”。活动免费，限额 20 人，可在二楼服务台报名。',
    pinned: false,
    author: 'librarian',
    daysAgo: 9,
  },
  {
    title: '自习区与阅览座位使用提示',
    content:
      '考试周期间阅览座位较为紧张，请勿以物品长时间占座。离开座位超过 30 分钟，馆员将协助清理桌面物品并统一保管。感谢配合，让每一位读者都能拥有安静的阅读空间。',
    pinned: false,
    author: 'admin',
    daysAgo: 18,
  },
];

function ago(now, days) {
  return new Date(now.getTime() - days * DAY_MS).toISOString();
}

function makeDemoUser(username, name, email, phone, role, password, card, createdAt) {
  return {
    username,
    name,
    email,
    phone,
    role,
    passwordHash: hashPassword(password),
    cardNumber: card,
    createdAt,
  };
}

export function seedDatabase(db, { demo = true, admin = {}, clock, quiet = false }) {
  const now = clock.now();
  const nowIso = now.toISOString();
  const today = clock.today();
  const year = today.slice(0, 4);
  const seedSummary = { demo, books: 0, readers: 0 };

  withTransaction(db, () => {
    writeDefaultSettings(db, { demoMode: demo });
    const adminUsername = admin.username || 'admin';
    const adminName = admin.name || (demo ? '周明远' : '图书馆管理员');
    const adminPassword = admin.password || 'Admin@123';
    const passwordError = validatePassword(adminPassword, '管理员密码');
    if (passwordError) throw new Error(`无法初始化管理员账号：${passwordError}`);
    if (!/^[A-Za-z0-9_]{3,20}$/.test(adminUsername)) {
      throw new Error('无法初始化管理员账号：ADMIN_USERNAME 需为 3–20 位字母、数字或下划线');
    }
    const adminEmail = demo ? 'admin@mojuan.example' : `${adminUsername.toLowerCase()}@library.local`;
    const adminId = Number(
      db
        .prepare(
          `INSERT INTO users (username, password_hash, name, email, phone, role, card_number, status, created_at, password_changed_at)
           VALUES (?, ?, ?, ?, ?, 'admin', NULL, 'active', ?, ?)`,
        )
        .run(
          adminUsername,
          hashPassword(adminPassword),
          adminName,
          adminEmail,
          demo ? '13800000001' : '',
          ago(now, 240),
          ago(now, 240),
        ).lastInsertRowid,
    );
    logAudit(db, {
      actor: { id: adminId, name: adminName, role: 'admin' },
      action: 'system.seed',
      entity: 'settings',
      detail: demo ? '初始化系统与演示数据' : '初始化系统与首个管理员账号',
      createdAt: nowIso,
    });

    if (!demo) {
      return;
    }

    const librarianId = Number(
      db
        .prepare(
          `INSERT INTO users (username, password_hash, name, email, phone, role, card_number, status, created_at, password_changed_at)
           VALUES (?, ?, ?, ?, ?, 'librarian', NULL, 'active', ?, ?)`,
        )
        .run(
          'librarian',
          hashPassword('Lib@12345'),
          '许静姝',
          'librarian@mojuan.example',
          '13800000002',
          ago(now, 228),
          ago(now, 228),
        ).lastInsertRowid,
    );
    const userIds = { admin: adminId, librarian: librarianId };
    const userNames = { admin: adminName, librarian: '许静姝' };
    const userRoles = { admin: 'admin', librarian: 'librarian' };
    DEMO_READERS.forEach(([username, name, email, phone], index) => {
      const card = `R${year}${String(index + 1).padStart(4, '0')}`;
      const createdAt = ago(now, 200 - index * 11);
      const id = Number(
        db
          .prepare(
            `INSERT INTO users (username, password_hash, name, email, phone, role, card_number, status, created_at, password_changed_at, last_login_at)
             VALUES (?, ?, ?, ?, ?, 'reader', ?, 'active', ?, ?, ?)`,
          )
          .run(
            username,
            hashPassword('Reader@123'),
            name,
            email,
            phone,
            card,
            createdAt,
            createdAt,
            ago(now, 1 + (index % 4)),
          ).lastInsertRowid,
      );
      userIds[username] = id;
      userNames[username] = name;
      userRoles[username] = 'reader';
      seedSummary.readers += 1;
      createNotification(db, {
        userId: id,
        type: 'welcome',
        title: '欢迎来到墨卷图书馆',
        message: '读者账户已开通。你可以在“图书检索”中发现好书，在“我的借阅”中管理借还。',
        link: '#/reader/home',
        createdAt,
        isRead: 1,
      });
    });
    createNotification(db, {
      userId: adminId,
      type: 'welcome',
      title: '欢迎使用墨卷图书馆管理系统',
      message: '演示数据已初始化。你可以从工作台查看馆藏、借阅与逾期概况。',
      link: '#/dashboard',
      createdAt: ago(now, 240),
      isRead: 1,
    });
    createNotification(db, {
      userId: librarianId,
      type: 'welcome',
      title: '欢迎使用墨卷图书馆管理系统',
      message: '你已获得馆藏、借阅、预约与公告管理权限，可随时在工作台查看馆务概况。',
      link: '#/dashboard',
      createdAt: ago(now, 228),
      isRead: 1,
    });

    const bookIds = {};
    const bookTitles = {};
    const insertBook = db.prepare(
      `INSERT INTO books
        (isbn, title, author, publisher, publish_year, category, description, call_number, location,
         total_copies, price_cents, cover_style, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    BOOKS.forEach(([title, author, category, publisher, publishYear, copies, price, description], index) => {
      const meta = CATEGORY_META[category] || CATEGORY_META.其他;
      const isbn = isbn13FromBody(`9787${String(100000 + index).padStart(8, '0')}`);
      const createdAt = ago(now, 120 - index * 2);
      const id = Number(
        insertBook.run(
          isbn,
          title,
          author,
          publisher,
          publishYear,
          category,
          description,
          `${meta.prefix}.${String((index % 12) + 1).padStart(2, '0')}`,
          meta.location,
          copies,
          Math.round(price * 100),
          index % 6,
          createdAt,
          createdAt,
        ).lastInsertRowid,
      );
      bookIds[title] = id;
      bookTitles[title] = { id, title, copies };
      seedSummary.books += 1;
    });

    const insertLoan = db.prepare(
      `INSERT INTO loans
        (book_id, user_id, borrowed_at, due_date, returned_at, renewed_count, overdue_days,
         fine_cents, fine_status, fine_settled_at, fine_settled_by, operator_id)
       VALUES (?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?)`,
    );

    const activePairs = new Set();
    ACTIVE_SPECS.forEach((spec) => {
      const book = bookTitles[spec.title];
      const userId = userIds[spec.reader];
      if (!book || !userId) return;
      activePairs.add(`${spec.reader}|${spec.title}`);
      insertLoan.run(
        book.id,
        userId,
        ago(now, spec.daysAgo),
        addDays(today, 30 - spec.daysAgo),
        null,
        0,
        0,
        'none',
        null,
        null,
        adminId,
      );
    });

    const readerKeys = DEMO_READERS.map(([username]) => username);
    let historyCreated = 0;
    for (let i = 0; i < 96; i += 1) {
      const readerKey = readerKeys[(i * 3 + 1) % readerKeys.length];
      const book = BOOKS[(i * 7 + 2) % BOOKS.length];
      if (activePairs.has(`${readerKey}|${book[0]}`)) continue;
      const daysAgoBorrow = Math.round(14 + i * 3.4);
      const duration = Math.min(6 + ((i * 7) % 22), daysAgoBorrow - 1);
      const daysAgoReturn = daysAgoBorrow - duration;
      if (daysAgoReturn < 1) continue;
      insertLoan.run(
        bookIds[book[0]],
        userIds[readerKey],
        ago(now, daysAgoBorrow),
        addDays(today, -daysAgoBorrow + 30),
        ago(now, daysAgoReturn),
        0,
        0,
        'none',
        null,
        null,
        adminId,
      );
      historyCreated += 1;
    }

    const fineLoans = [
      {
        reader: 'reader03',
        title: '边城',
        daysAgoBorrow: 45,
        daysAgoReturn: 8,
        status: 'unpaid',
        settledBy: null,
      },
      {
        reader: 'reader06',
        title: '月亮与六便士',
        daysAgoBorrow: 80,
        daysAgoReturn: 46,
        status: 'paid',
        settledBy: adminId,
      },
      {
        reader: 'reader02',
        title: '艺术的故事',
        daysAgoBorrow: 104,
        daysAgoReturn: 71,
        status: 'waived',
        settledBy: librarianId,
      },
    ];
    fineLoans.forEach((item) => {
      const overdueDays = item.daysAgoBorrow - 30 - item.daysAgoReturn;
      const fineCents = overdueDays * 50;
      const returnedAt = ago(now, item.daysAgoReturn);
      insertLoan.run(
        bookIds[item.title],
        userIds[item.reader],
        ago(now, item.daysAgoBorrow),
        addDays(today, -item.daysAgoBorrow + 30),
        returnedAt,
        overdueDays,
        fineCents,
        item.status,
        item.status === 'unpaid' ? null : returnedAt,
        item.settledBy,
        adminId,
      );
    });

    const insertReservation = db.prepare(
      `INSERT INTO reservations (book_id, user_id, status, created_at, ready_at, expires_at, closed_at)
       VALUES (?, ?, ?, ?, ?, ?, NULL)`,
    );
    const waitingThreeBodyOne = ago(now, 2);
    const waitingThreeBodyTwo = ago(now, 1);
    const waitingMing = ago(now, 3);
    insertReservation.run(bookIds['三体'], userIds.reader01, 'waiting', waitingThreeBodyOne, null, null);
    insertReservation.run(bookIds['三体'], userIds.reader03, 'waiting', waitingThreeBodyTwo, null, null);
    insertReservation.run(
      bookIds['明朝那些事儿（第一部）'],
      userIds.reader02,
      'waiting',
      waitingMing,
      null,
      null,
    );
    const readyAt = ago(now, 0.75);
    const expiresAt = new Date(now.getTime() + 2 * DAY_MS).toISOString();
    insertReservation.run(bookIds['小王子'], userIds.reader01, 'ready', ago(now, 4), readyAt, expiresAt);

    createNotification(db, {
      userId: userIds.reader03,
      type: 'fine',
      title: '图书逾期归还提醒',
      message: '《边城》已归还，逾期 7 天，产生逾期费 ¥3.50，请到服务台结清。',
      link: '#/reader/loans',
      createdAt: ago(now, 8),
    });
    createNotification(db, {
      userId: userIds.reader06,
      type: 'fine',
      title: '逾期费已结清',
      message: '《月亮与六便士》的逾期费 ¥2.00 已确认缴纳，感谢配合。',
      link: '#/reader/loans',
      createdAt: ago(now, 46),
      isRead: 1,
    });
    createNotification(db, {
      userId: userIds.reader02,
      type: 'fine',
      title: '逾期费已免除',
      message: '《艺术的故事》的逾期费 ¥1.50 已由馆员免除。',
      link: '#/reader/loans',
      createdAt: ago(now, 71),
      isRead: 1,
    });
    createNotification(db, {
      userId: userIds.reader01,
      type: 'reservation',
      title: '预约图书已到馆',
      message: `您预约的《小王子》已到馆，请在 ${dateTimeStringInTimeZone(new Date(expiresAt), clock.timeZone)} 前借阅，逾期将自动释放。`,
      link: '#/reader/reservations',
      createdAt: readyAt,
    });
    notifyStaff(db, {
      type: 'reservation',
      title: '读者预约图书',
      message: '林知夏 预约了《三体》，当前排队第 1 位。',
      link: '#/reservations',
      createdAt: waitingThreeBodyOne,
    });
    notifyStaff(db, {
      type: 'reservation',
      title: '读者预约图书',
      message: '苏念 预约了《三体》，当前排队第 2 位。',
      link: '#/reservations',
      createdAt: waitingThreeBodyTwo,
    });
    notifyStaff(db, {
      type: 'reservation',
      title: '读者预约图书',
      message: '陈景行 预约了《明朝那些事儿（第一部）》，当前排队第 1 位。',
      link: '#/reservations',
      createdAt: waitingMing,
    });

    const favoriteMap = {
      reader01: ['活着', '小王子', '百年孤独', '置身事内'],
      reader02: ['三体', '算法导论'],
      reader03: ['红楼梦', '乡土中国'],
      reader05: ['人类简史'],
      reader07: ['月亮与六便士'],
      reader09: ['时间简史', '数学之美'],
    };
    const insertFavorite = db.prepare(
      'INSERT OR IGNORE INTO favorites (user_id, book_id, created_at) VALUES (?, ?, ?)',
    );
    Object.entries(favoriteMap).forEach(([readerKey, titles], readerIndex) => {
      titles.forEach((title, index) => {
        insertFavorite.run(userIds[readerKey], bookIds[title], ago(now, 15 - readerIndex + index * 0.5));
      });
    });

    const insertAnnouncement = db.prepare(
      `INSERT INTO announcements (title, content, pinned, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    );
    ANNOUNCEMENTS.forEach((item) => {
      const createdAt = ago(now, item.daysAgo);
      insertAnnouncement.run(
        item.title,
        item.content,
        item.pinned ? 1 : 0,
        userIds[item.author],
        createdAt,
        createdAt,
      );
    });
    logAudit(db, {
      actor: { id: adminId, name: adminName, role: 'admin' },
      action: 'book.create',
      entity: 'book',
      entityId: bookIds['置身事内'],
      detail: '新增图书《置身事内》，馆藏 4 册',
      createdAt: ago(now, 20),
    });
    logAudit(db, {
      actor: { id: adminId, name: adminName, role: 'admin' },
      action: 'announcement.create',
      entity: 'announcement',
      entityId: 1,
      detail: '发布公告《欢迎使用墨卷图书馆》（置顶）',
      createdAt: ago(now, 25),
    });
    logAudit(db, {
      actor: { id: librarianId, name: '许静姝', role: 'librarian' },
      action: 'announcement.create',
      entity: 'announcement',
      entityId: 2,
      detail: '发布公告《新书上架｜冬季阅读书单》',
      createdAt: ago(now, 5),
    });
    logAudit(db, {
      actor: { id: userIds.reader01, name: '林知夏', role: 'reader' },
      action: 'loan.create',
      entity: 'loan',
      entityId: null,
      detail: `借阅《活着》，应还日期 ${addDays(today, 22)}`,
      createdAt: ago(now, 8),
    });
    logAudit(db, {
      actor: { id: userIds.reader07, name: '顾清和', role: 'reader' },
      action: 'loan.create',
      entity: 'loan',
      entityId: null,
      detail: `借阅《百年孤独》，应还日期 ${addDays(today, 24)}`,
      createdAt: ago(now, 6),
    });
    logAudit(db, {
      actor: { id: userIds.reader08, name: '唐可心', role: 'reader' },
      action: 'loan.create',
      entity: 'loan',
      entityId: null,
      detail: `借阅《三体》，应还日期 ${addDays(today, 18)}`,
      createdAt: ago(now, 12),
    });
    logAudit(db, {
      actor: { id: userIds.reader02, name: '陈景行', role: 'reader' },
      action: 'reservation.create',
      entity: 'reservation',
      entityId: 3,
      detail: '预约《明朝那些事儿（第一部）》，当前排队第 1 位',
      createdAt: waitingMing,
    });
    logAudit(db, {
      actor: { id: userIds.reader01, name: '林知夏', role: 'reader' },
      action: 'reservation.create',
      entity: 'reservation',
      entityId: 1,
      detail: '预约《三体》，当前排队第 1 位',
      createdAt: waitingThreeBodyOne,
    });
    logAudit(db, {
      actor: { id: userIds.reader03, name: '苏念', role: 'reader' },
      action: 'reservation.create',
      entity: 'reservation',
      entityId: 2,
      detail: '预约《三体》，当前排队第 2 位',
      createdAt: waitingThreeBodyTwo,
    });
    logAudit(db, {
      actor: SYSTEM_ACTOR,
      action: 'reservation.ready',
      entity: 'reservation',
      entityId: 4,
      detail: `《小王子》已为读者 林知夏 保留，保留截止 ${dateTimeStringInTimeZone(new Date(expiresAt), clock.timeZone)}`,
      createdAt: readyAt,
    });
    logAudit(db, {
      actor: { id: userIds.reader03, name: '苏念', role: 'reader' },
      action: 'loan.return',
      entity: 'loan',
      entityId: null,
      detail: '归还《边城》，逾期 7 天，产生罚金 ¥3.50',
      createdAt: ago(now, 8),
    });
    logAudit(db, {
      actor: { id: adminId, name: adminName, role: 'admin' },
      action: 'fine.pay',
      entity: 'loan',
      entityId: null,
      detail: '收取《月亮与六便士》（读者 沈听澜）逾期费 ¥2.00',
      createdAt: ago(now, 46),
    });
    logAudit(db, {
      actor: { id: librarianId, name: '许静姝', role: 'librarian' },
      action: 'fine.waive',
      entity: 'loan',
      entityId: null,
      detail: '免除《艺术的故事》（读者 陈景行）逾期费 ¥1.50',
      createdAt: ago(now, 71),
    });
    logAudit(db, {
      actor: { id: adminId, name: adminName, role: 'admin' },
      action: 'settings.update',
      entity: 'settings',
      entityId: null,
      detail: '确认借阅规则：借期 30 天，最多可借 5 册，可续借 1 次',
      createdAt: ago(now, 30),
    });
    logAudit(db, {
      actor: { id: adminId, name: adminName, role: 'admin' },
      action: 'auth.login',
      entity: 'auth',
      entityId: adminId,
      detail: '管理员登录系统',
      createdAt: ago(now, 0.08),
    });
    seedSummary.historyLoans = historyCreated + fineLoans.length;
  });

  if (!quiet) {
    if (demo) {
      console.log(
        `[墨卷] 已初始化演示数据：${seedSummary.books} 种图书、${seedSummary.readers} 位读者、${seedSummary.historyLoans || 0} 条历史借阅。`,
      );
    } else {
      console.log('[墨卷] 已初始化空白数据库与首个管理员账号。');
    }
  }
}
