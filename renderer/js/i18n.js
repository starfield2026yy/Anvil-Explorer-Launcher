// 界面语言：简体中文（默认）/ 繁體中文 / English
//
// 做法刻意从简：不改每个页面的写法，而是在渲染完之后按「整段文字」查表替换。
//   · 简体中文：原样不动
//   · 繁體中文：单字表（简→繁）+ 少量词级修正，动态拼出来的句子也能转
//   · English：一张中文原文 → 英文的表，表里没有的句子保持中文（不会翻出乱码）
// 语言存在 config.language 里，设置页切完立即对整页重刷一遍。

export const LANGS = [
  { id: 'zh-CN', label: '简体中文', tag: 'zh-CN' },
  { id: 'zh-TW', label: '繁體中文', tag: 'zh-Hant' },
  { id: 'en', label: 'English', tag: 'en' },
  { id: 'ja', label: '日本語', tag: 'ja' },
  { id: 'ko', label: '한국어', tag: 'ko' },
  { id: 'es', label: 'Español', tag: 'es' },
  { id: 'ru', label: 'Русский', tag: 'ru' },
  { id: 'fr', label: 'Français', tag: 'fr' },
];

const LANG_TAG = Object.fromEntries(LANGS.map((l) => [l.id, l.tag]));

let current = 'zh-CN';
export function getLang() { return current; }
export function langLabel(id = current) { return (LANGS.find((l) => l.id === id) || LANGS[0]).label; }

// 简→繁单字表（成对排：简繁简繁…），由 OpenCC 的 s2tw 生成，覆盖常用与次常用汉字
const S2T_PAIRS =
  '万萬与與丑醜专專业業丛叢东東丝絲丢丟两兩严嚴丧喪个個丰豐临臨为為丽麗举舉么麼义義乌烏乐樂乔喬习習乡鄉书書买買乱亂争爭于於亏虧云雲亘亙亚亞产產亩畝亲親亵褻亸嚲亿億仅僅仆僕从從仑侖仓倉仪儀们們价價众眾优優伙夥会會伛傴伞傘伟偉传傳伡俥伣俔伤傷伥倀伦倫伧傖伪偽伫佇体體余餘佣傭佥僉侠俠侣侶侥僥侦偵侧側侨僑侩儈侪儕侬儂侭儘俣俁俦儔俨儼俩倆俪儷俫倈俭儉债債倾傾偬傯偻僂偾僨偿償傤儎傥儻傧儐储儲傩儺僞偽儿兒兑兌兖兗党黨兰蘭关關兴興兹茲养養兽獸冁囅内內冈岡册冊写寫军軍农農冯馮冲衝决決况況冻凍净淨凄悽准準凉涼减減凑湊凛凜几幾凤鳳凫鳧凭憑凯凱凶兇击擊凿鑿刍芻划劃刘劉则則刚剛创創删刪别別刬剗刭剄刹剎刽劊刾㓨刿劌剀剴剂劑剐剮剑劍剥剝剧劇劝勸办辦务務劢勱动動励勵劲勁劳勞势勢勋勳勚勩匀勻匦匭匮匱区區医醫华華协協单單卖賣占佔卢盧卤滷卧臥卫衛却卻卺巹厂廠厅廳历歷厉厲压壓厌厭厍厙厐龎厕廁厘釐厢廂厣厴厦廈厨廚厩廄厮廝县縣叁叄参參叆靉叇靆双雙发發变變叙敘叠疊台臺叶葉号號叹嘆叽嘰吁籲后後吓嚇吕呂吗嗎吨噸听聽启啟吴吳呐吶呒嘸呓囈呕嘔呖嚦呗唄员員呙咼呛嗆呜嗚咏詠咙嚨咛嚀咝噝咤吒咨諮咸鹹响響哑啞哒噠哓嘵哔嗶哕噦哗譁哙噲哜嚌哝噥哟喲唛嘜唝嗊唠嘮唡啢唢嗩唤喚啓啟啧嘖啬嗇啭囀啮齧啯嘓啰囉啴嘽啸嘯喫吃喷噴喽嘍喾嚳嗫囁嗳噯嘘噓嘤嚶嘱囑噜嚕嚣囂团團园園囱囪围圍囵圇国國图圖圆圓圣聖圹壙场場坏壞块塊坚堅坛壇坜壢坝壩坞塢坟墳坠墜垄壟垅壠垆壚垒壘垦墾垩堊垫墊垭埡垯墶垱壋垲塏垴堖埘塒埙壎埚堝堑塹堕墮塆壪墙牆壮壯声聲壳殼壶壺壸壼处處备備复復够夠头頭夸誇夹夾夺奪奁奩奂奐奋奮奖獎奥奧妆妝妇婦妈媽妩嫵妪嫗妫媯姗姍姹奼娄婁娅婭娆嬈娇嬌娈孌娱娛娲媧娴嫻婳嫿婴嬰婵嬋婶嬸媪媼媭嬃嫒嬡嫔嬪嫱嬙嫺嫻嬀媯嬷嬤孙孫学學孪孿宁寧宝寶实實宠寵审審宪憲宫宮宽寬宾賓寝寢对對寻尋导導寿壽将將尔爾尘塵尝嘗尧堯尴尷尸屍尽盡层層屃屓屉屜届屆属屬屡屢屦屨屿嶼岁歲岂豈岖嶇岗崗岘峴岚嵐岛島岩巖岭嶺岳嶽岽崬岿巋峃嶨峄嶧峡峽峣嶢峤嶠峥崢峦巒峯峰崂嶗崃崍崄嶮崭嶄嵘嶸嵚嶔嵝嶁巅巔巩鞏巯巰币幣帅帥师師帏幃帐帳帘簾帜幟带帶帧幀帮幫帱幬帻幘帼幗幂冪干幹并並幺么广廣庄莊庆慶庐廬庑廡库庫应應庙廟庞龐废廢庼廎廪廩开開异異弃棄弑弒张張弥彌弪弳弯彎弹彈强強归歸当當录錄彟彠彦彥彨彲彻徹征徵径徑徕徠忆憶忏懺忧憂忾愾怀懷态態怂慫怃憮怄慪怅悵怆愴怜憐总總怼懟怿懌恋戀恒恆恳懇恶惡恸慟恹懨恺愷恻惻恼惱恽惲悦悅悫愨悬懸悭慳悮悞悯憫惊驚惧懼惨慘惩懲惫憊惬愜惭慚惮憚惯慣愠慍愤憤愦憒愿願慑懾慭憖懑懣懒懶懔懍戆戇戋戔戏戲戗戧战戰戬戩戯戱户戶扑撲托託执執扩擴扪捫扫掃扬揚扰擾抚撫抛拋抟摶抠摳抡掄抢搶护護报報担擔拟擬拢攏拣揀拥擁拦攔拧擰拨撥择擇挂掛挚摯挛攣挜掗挝撾挞撻挟挾挠撓挡擋挢撟挣掙挤擠挥揮挦撏捝挩捞撈损損捡撿换換捣搗据據掳擄掴摑掷擲掸撣掺摻掼摜揽攬揾搵揿撳搀攙搁擱搂摟搄揯搅攪携攜摄攝摅攄摆擺摇搖摈擯摊攤撄攖撑撐撵攆撷擷撸擼撺攛擜㩵擞擻擡抬攒攢敌敵敚敓敛斂敩斆数數斋齋斓斕斗鬥斩斬断斷无無旧舊时時旷曠旸暘昙曇昵暱昼晝昽曨显顯晋晉晒曬晓曉晔曄晕暈晖暉暂暫暅𣈶暧曖术術朴樸机機杀殺杂雜权權杠槓条條来來杨楊杩榪杰傑极極构構枞樅枢樞枣棗枥櫪枧梘枨棖枪槍枫楓枭梟柜櫃柠檸柽檉栀梔栅柵标標栈棧栉櫛栊櫳栋棟栌櫨栎櫟栏欄树樹栖棲栗慄样樣栾欒桠椏桡橈桢楨档檔桤榿桥橋桦樺桧檜桨槳桩樁桪樳梦夢梼檮梾棶梿槤检檢棁梲棂欞棱稜椁槨椝槼椟櫝椠槧椢槶椤欏椫樿椭橢椮槮楼樓榄欖榅榲榇櫬榈櫚榉櫸榝樧槚檟槛檻槟檳槠櫧横橫樯檣樱櫻橥櫫橱櫥橹櫓橼櫞檐簷檩檁欢歡欤歟欧歐歼殲殁歿殇殤残殘殒殞殓殮殚殫殡殯殴毆毁毀毂轂毕畢毙斃毡氈毵毿毶𣯶氇氌气氣氢氫氩氬氲氳汇匯汉漢污汙汤湯汹洶沄澐沟溝没沒沣灃沤漚沥瀝沦淪沧滄沨渢沩溈沪滬泄洩泞濘泪淚泶澩泷瀧泸瀘泺濼泻瀉泼潑泽澤泾涇洁潔洒灑洼窪浃浹浅淺浆漿浇澆浈湞浉溮浊濁测測浍澮济濟浏瀏浐滻浑渾浒滸浓濃浔潯浕濜涂塗涌湧涚涗涛濤涝澇涞淶涟漣涠潿涡渦涢溳涣渙涤滌润潤涧澗涨漲涩澀淀澱渊淵渌淥渍漬渎瀆渐漸渑澠渔漁渖瀋渗滲温溫游遊湾灣湿溼溁濚溃潰溅濺溆漵溇漊滗潷滚滾滞滯滟灩滠灄满滿滢瀅滤濾滥濫滦灤滨濱滩灘滪澦潆瀠潇瀟潋瀲潍濰潙溈潜潛潨潀潴瀦澛瀂澜瀾濑瀨濒瀕灏灝灭滅灯燈灵靈灾災灿燦炀煬炉爐炖燉炜煒炝熗点點炼煉炽熾烁爍烂爛烃烴烛燭烟煙烦煩烧燒烨燁烩燴烫燙烬燼热熱焕煥焖燜焘燾煴熅熏燻爱愛爲為爷爺牀床牍牘牦犛牵牽牺犧犊犢状狀犷獷犸獁犹猶狈狽狝獮狞獰独獨狭狹狮獅狯獪狰猙狱獄狲猻猃獫猎獵猕獼猡玀猪豬猫貓猬蝟献獻獭獺玑璣玙璵玚瑒玛瑪玮瑋环環现現玱瑲玺璽珐琺珑瓏珰璫珲琿琎璡琏璉琐瑣琼瓊瑶瑤瑷璦瑸璸璎瓔瓒瓚瓮甕瓯甌电電画畫畅暢畴疇疖癤疗療疟瘧疠癘疡瘍疬癧疭瘲疮瘡疯瘋疱皰疴痾痈癰痉痙痒癢痖瘂痨癆痪瘓痫癇痹痺瘅癉瘆瘮瘗瘞瘘瘻瘪癟瘫癱瘾癮瘿癭癞癩癡痴癣癬癫癲皁皂皑皚皱皺皲皸盏盞盐鹽监監盖蓋盗盜盘盤眍瞘眦眥眬矓着著睁睜睐睞睑瞼睾睪瞆瞶瞒瞞瞩矚矫矯矶磯矾礬矿礦砀碭码碼砖磚砗硨砚硯砜碸砺礪砻礱砾礫础礎硁硜硕碩硖硤硗磽硙磑硚礄确確硵磠硷礆碍礙碛磧碜磣碱鹼礼禮祃禡祎禕祕秘祢禰祯禎祷禱祸禍禀稟禄祿禅禪离離秃禿秆稈种種积積称稱秽穢秾穠稆穭税稅稣穌稳穩穑穡穞穭穷窮窃竊窍竅窎窵窑窯窜竄窝窩窥窺窦竇窭窶竈灶竖豎竞競笃篤笋筍笔筆笕筧笺箋笼籠笾籩筑築筚篳筛篩筜簹筝箏筹籌筼篔签籤筿篠简簡箓籙箦簀箧篋箨籜箩籮箪簞箫簫篑簣篓簍篮籃篯籛篱籬簖籪籁籟籴糴类類籼秈粜糶粝糲粤粵粪糞粮糧糁糝糇餱糉粽糍餈紧緊絷縶緼縕縆緪繮韁纔才纟糹纠糾纡紆红紅纣紂纤纖纥紇约約级級纨紈纩纊纪紀纫紉纬緯纭紜纮紘纯純纰紕纱紗纲綱纳納纴紝纵縱纶綸纷紛纸紙纹紋纺紡纻紵纼紖纽紐纾紓线線绀紺绁紲绂紱练練组組绅紳细細织織终終绉縐绊絆绋紼绌絀绍紹绎繹经經绐紿绑綁绒絨结結绔絝绕繞绖絰绗絎绘繪给給绚絢绛絳络絡绝絕绞絞统統绠綆绡綃绢絹绣繡绤綌绥綏绦絛继繼绨綈绩績绪緒绫綾绬緓续續绮綺绯緋绰綽绱鞝绲緄绳繩维維绵綿绶綬绷繃绸綢绹綯绺綹绻綣综綜绽綻绾綰绿綠缀綴缁緇缂緙缃緗缄緘缅緬缆纜缇緹缈緲缉緝缊縕缋繢缌緦缍綞缎緞缏緶缐線缑緱缒縋缓緩缔締缕縷编編缗緡缘緣缙縉缚縛缛縟缜縝缝縫缞縗缟縞缠纏缡縭缢縊缣縑缤繽缥縹缦縵缧縲缨纓缩縮缪繆缫繅缬纈缭繚缮繕缯繒缰韁缱繾缲繰缳繯缴繳缵纘罂罌网網罗羅罚罰罢罷罴羆羁羈羟羥羡羨羣群翘翹翙翽翚翬耢耮耧耬耸聳耻恥聂聶聋聾职職聍聹联聯聩聵聪聰肃肅肠腸肤膚肮骯肴餚肾腎肿腫胀脹胁脅胆膽胜勝胧朧胨腖胪臚胫脛胶膠脉脈脍膾脏髒脐臍脑腦脓膿脔臠脚腳脣唇脱脫脶腡脸臉腊臘腌醃腘膕腭顎腻膩腼靦腽膃腾騰膑臏膻羶臜臢舆輿舣艤舰艦舱艙舻艫艰艱艳豔艺藝节節芈羋芗薌芜蕪芦蘆苁蓯苇葦苈藶苋莧苌萇苍蒼苎苧苏蘇苧薴苹蘋范範茎莖茏蘢茑蔦茔塋茕煢茧繭荆荊荐薦荙薘荚莢荛蕘荜蓽荝萴荞蕎荟薈荠薺荡蕩荣榮荤葷荥滎荦犖荧熒荨蕁荩藎荪蓀荫蔭荬蕒荭葒荮葤药藥莅蒞莱萊莲蓮莳蒔莴萵莶薟获獲莸蕕莹瑩莺鶯莼蓴萚蘀萝蘿萤螢营營萦縈萧蕭萨薩葱蔥蒀蒕蒇蕆蒉蕢蒋蔣蒌蔞蒏醟蓝藍蓟薊蓠蘺蓣蕷蓥鎣蓦驀蔂虆蔘參蔷薔蔹蘞蔺藺蔼藹蔿蒍蕰薀蕲蘄蕴蘊薮藪藓蘚藴蘊蘖櫱虏虜虑慮虚虛虫蟲虬虯虮蟣虱蝨虽雖虾蝦虿蠆蚀蝕蚁蟻蚂螞蚃蠁蚕蠶蚝蠔蚬蜆蛊蠱蛎蠣蛏蟶蛮蠻蛰蟄蛱蛺蛲蟯蛳螄蛴蠐蜕蛻蜗蝸蜡蠟蝇蠅蝈蟈蝉蟬蝎蠍蝼螻蝾蠑螀螿螨蟎蟏蠨衅釁衆眾衔銜补補衬襯衮袞袄襖袅嫋袆褘袜襪袭襲袯襏装裝裆襠裈褌裏裡裢褳裣襝裤褲裥襉褛褸褴襤襕襴覈核见見观觀觃覎规規觅覓视視觇覘览覽觉覺觊覬觋覡觌覿觍覥觎覦觏覯觐覲觑覷觞觴触觸觯觶訚誾詟讋誉譽誊謄讠訁计計订訂讣訃认認讥譏讦訐讧訌讨討让讓讪訕讫訖讬託训訓议議讯訊记記讱訒讲講讳諱讴謳讵詎讶訝讷訥许許讹訛论論讻訩讼訟讽諷设設访訪诀訣证證诂詁诃訶评評诅詛识識诇詗诈詐诉訴诊診诋詆诌謅词詞诎詘诏詔诐詖译譯诒詒诓誆诔誄试試诖詿诗詩诘詰诙詼诚誠诛誅诜詵话話诞誕诟詬诠詮诡詭询詢诣詣诤諍该該详詳诧詫诨諢诩詡诪譸诫誡诬誣语語诮誚误誤诰誥诱誘诲誨诳誑说說诵誦诶誒请請诸諸诹諏诺諾读讀诼諑诽誹课課诿諉谀諛谁誰谂諗调調谄諂谅諒谆諄谇誶谈談谉讅谊誼谋謀谌諶谍諜谎謊谏諫谐諧谑謔谒謁谓謂谔諤谕諭谖諼谗讒谘諮谙諳谚諺谛諦谜謎谝諞谞諝谟謨谠讜谡謖谢謝谣謠谤謗谥諡谦謙谧謐谨謹谩謾谪謫谫譾谬謬谭譚谮譖谯譙谰讕谱譜谲譎谳讞谴譴谵譫谶讖豮豶贝貝贞貞负負贠貟贡貢财財责責贤賢败敗账賬货貨质質贩販贪貪贫貧贬貶购購贮貯贯貫贰貳贱賤贲賁贳貰贴貼贵貴贶貺贷貸贸貿费費贺賀贻貽贼賊贽贄贾賈贿賄赀貲赁賃赂賂赃贓资資赅賅赆贐赇賕赈賑赉賚赊賒赋賦赌賭赍齎赎贖赏賞赐賜赑贔赒賙赓賡赔賠赕賧赖賴赗賵赘贅赙賻赚賺赛賽赜賾赝贗赞贊赟贇赠贈赡贍赢贏赣贛赪赬赵趙赶趕趋趨趱趲趸躉跃躍跄蹌跖蹠跞躒践踐跶躂跷蹺跸蹕跹躚跻躋踊踴踌躊踪蹤踬躓踯躑蹑躡蹒蹣蹰躕蹿躥躏躪躜躦躯軀輼轀车車轧軋轨軌轩軒轪軑轫軔转轉轭軛轮輪软軟轰轟轱軲轲軻轳轤轴軸轵軹轶軼轷軤轸軫轹轢轺軺轻輕轼軾载載轾輊轿轎辀輈辁輇辂輅较較辄輒辅輔辆輛辇輦辈輩辉輝辊輥辋輞辌輬辍輟辎輜辏輳辐輻辑輯辒轀输輸辔轡辕轅辖轄辗輾辘轆辙轍辚轔辞辭辟闢辩辯辫辮边邊辽遼达達迁遷过過迈邁运運还還这這进進远遠违違连連迟遲迩邇迳逕迹跡适適选選逊遜递遞逦邐逻邏遗遺遥遙邓鄧邝鄺邬鄔邮郵邹鄒邺鄴邻鄰郁鬱郏郟郐鄶郑鄭郓鄆郦酈郧鄖郸鄲酂酇酝醞酦醱酱醬酽釅酾釃酿釀醖醞采採释釋里裡鉢缽鉴鑑銮鑾錾鏨鍼針钅釒钆釓钇釔针針钉釘钊釗钋釙钌釕钍釷钎釺钏釧钐釤钑鈒钒釩钓釣钔鍆钕釹钖鍚钗釵钘鈃钙鈣钚鈈钛鈦钜鉅钝鈍钞鈔钟鍾钠鈉钡鋇钢鋼钣鈑钤鈐钥鑰钦欽钧鈞钨鎢钩鉤钪鈧钫鈁钬鈥钭鈄钮鈕钯鈀钰鈺钱錢钲鉦钳鉗钴鈷钵缽钶鈳钷鉕钸鈽钹鈸钺鉞钻鑽钼鉬钽鉭钾鉀钿鈿铀鈾铁鐵铂鉑铃鈴铄鑠铅鉛铆鉚铇鉋铈鈰铉鉉铊鉈铋鉍铌鈮铍鈹铎鐸铏鉶铐銬铑銠铒鉺铓鋩铔錏铕銪铖鋮铗鋏铘鋣铙鐃铚銍铛鐺铜銅铝鋁铞銱铟銦铠鎧铡鍘铢銖铣銑铤鋌铥銩铦銛铧鏵铨銓铩鎩铪鉿铫銚铬鉻铭銘铮錚铯銫铰鉸铱銥铲鏟铳銃铴鐋铵銨银銀铷銣铸鑄铹鐒铺鋪铻鋙铼錸铽鋱链鏈铿鏗销銷锁鎖锂鋰锃鋥锄鋤锅鍋锆鋯锇鋨锈鏽锉銼锊鋝锋鋒锌鋅锍鋶锎鐦锏鐧锐銳锑銻锒鋃锓鋟锔鋦锕錒锖錆锗鍺锘鍩错錯锚錨锛錛锜錡锝鍀锞錁锟錕锠錩锡錫锢錮锣鑼锤錘锥錐锦錦锧鑕锨鍁锩錈锪鍃锫錇锬錟锭錠键鍵锯鋸锰錳锱錙锲鍥锳鍈锴鍇锵鏘锶鍶锷鍔锸鍤锹鍬锺鍾锻鍛锼鎪锽鍠锾鍰锿鎄镀鍍镁鎂镂鏤镃鎡镄鐨镅鎇镆鏌镇鎮镈鎛镉鎘镊鑷镋钂镌鐫镍鎳镎鎿镏鎦镐鎬镑鎊镒鎰镓鎵镔鑌镕鎔镖鏢镗鏜镘鏝镙鏍镚鏰镛鏞镜鏡镝鏑镞鏃镟鏇镠鏐镡鐔镢钁镣鐐镤鏷镥鑥镦鐓镧鑭镨鐠镩鑹镪鏹镫鐙镬鑊镭鐳镮鐶镯鐲镰鐮镱鐿镲鑔镳鑣镴鑞镵鑱镶鑲长長门門闩閂闪閃闫閆闬閈闭閉问問闯闖闰閏闱闈闲閒闳閎间間闵閔闶閌闷悶闸閘闹鬧闺閨闻聞闼闥闽閩闾閭闿闓阀閥阁閣阂閡阃閫阄鬮阅閱阆閬阇闍阈閾阉閹阊閶阋鬩阌閿阍閽阎閻阏閼阐闡阑闌阒闃阓闠阔闊阕闋阖闔阗闐阘闒阙闕阚闞阛闤队隊阳陽阴陰阵陣阶階际際陆陸陇隴陈陳陉陘陕陝陦隯陧隉陨隕险險随隨隐隱隶隸隽雋难難雇僱雏雛雠讎雳靂雾霧霁霽霉黴霡霢霭靄靓靚靔靝静靜靥靨鞑韃鞒鞽鞯韉鞲韝韦韋韧韌韨韍韩韓韪韙韫韞韬韜韵韻页頁顶頂顷頃顸頇项項顺順须須顼頊顽頑顾顧顿頓颀頎颁頒颂頌颃頏预預颅顱领領颇頗颈頸颉頡颊頰颋頲颌頜颍潁颎熲颏頦颐頤频頻颒頮颓頹颔頷颕頴颖穎颗顆题題颙顒颚顎颛顓颜顏额額颞顳颟顢颠顛颡顙颢顥颣纇颤顫颥顬颦顰颧顴风風飏颺飐颭飑颮飒颯飓颶飔颸飕颼飖颻飗飀飘飄飙飆飚飈飞飛飨饗餍饜饣飠饤飣饥飢饦飥饧餳饨飩饩餼饪飪饫飫饬飭饭飯饮飲饯餞饰飾饱飽饲飼饳飿饴飴饵餌饶饒饷餉饸餄饹餎饺餃饻餏饼餅饽餑饾餖饿餓馀餘馁餒馂餕馃餜馄餛馅餡馆館馇餷馈饋馉餶馊餿馋饞馌饁馍饃馎餺馏餾馐饈馑饉馒饅馓饊馔饌馕饢马馬驭馭驮馱驯馴驰馳驱驅驲馹驳駁驴驢驵駔驶駛驷駟驸駙驹駒驺騶驻駐驼駝驽駑驾駕驿驛骀駘骁驍骂罵骃駰骄驕骅驊骆駱骇駭骈駢骉驫骊驪骋騁验驗骍騂骎駸骏駿骐騏骑騎骒騍骓騅骔騌骕驌骖驂骗騙骘騭骙騤骚騷骛騖骜驁骝騮骞騫骟騸骠驃骡騾骢驄骣驏骤驟骥驥骦驦骧驤髅髏髋髖髌髕鬓鬢鬶鬹魇魘魉魎鮎鯰鱼魚鱽魛鱾魢鱿魷鲀魨鲁魯鲂魴鲃䰾鲄魺鲅鮁鲆鮃鲇鯰鲈鱸鲉鮋鲊鮓鲋鮒鲌鮊鲍鮑鲎鱟鲏鮍鲐鮐鲑鮭鲒鮚鲓鮳鲔鮪鲕鮞鲖鮦鲗鰂鲘鮜鲙鱠鲚鱭鲛鮫鲜鮮鲝鮺鲞鯗鲟鱘鲠鯁鲡鱺鲢鰱鲣鰹鲤鯉鲥鰣鲦鰷鲧鯀鲨鯊鲩鯇鲪鮶鲫鯽鲬鯒鲭鯖鲮鯪鲯鯕鲰鯫鲱鯡鲲鯤鲳鯧鲴鯝鲵鯢鲶鯰鲷鯛鲸鯨鲹鰺鲺鯴鲻鯔鲼鱝鲽鰈鲾鰏鲿鱨鳀鯷鳁鰮鳂鰃鳃鰓鳄鱷鳅鰍鳆鰒鳇鰉鳈鰁鳉鱂鳊鯿鳋鰠鳌鰲鳍鰭鳎鰨鳏鰥鳐鰩鳑鰟鳒鰜鳓鰳鳔鰾鳕鱈鳖鱉鳗鰻鳘鰵鳙鱅鳚䲁鳛鰼鳜鱖鳝鱔鳞鱗鳟鱒鳠鱯鳡鱤鳢鱧鳣鱣鳤䲘鸟鳥鸠鳩鸡雞鸢鳶鸣鳴鸤鳲鸥鷗鸦鴉鸧鶬鸨鴇鸩鴆鸪鴣鸫鶇鸬鸕鸭鴨鸮鴞鸯鴦鸰鴒鸱鴟鸲鴝鸳鴛鸴鷽鸵鴕鸶鷥鸷鷙鸸鴯鸹鴰鸺鵂鸻鴴鸼鵃鸽鴿鸾鸞鸿鴻鹀鵐鹁鵓鹂鸝鹃鵑鹄鵠鹅鵝鹆鵒鹇鷳鹈鵜鹉鵡鹊鵲鹋鶓鹌鵪鹍鵾鹎鵯鹏鵬鹐鵮鹑鶉鹒鶊鹓鵷鹔鷫鹕鶘鹖鶡鹗鶚鹘鶻鹙鶖鹚鷀鹛鶥鹜鶩鹝鷊鹞鷂鹟鶲鹠鶹鹡鶺鹢鷁鹣鶼鹤鶴鹥鷖鹦鸚鹧鷓鹨鷚鹩鷯鹪鷦鹫鷲鹬鷸鹭鷺鹮䴉鹯鸇鹰鷹鹱鸌鹲鸏鹳鸛鹴鸘鹾鹺麦麥麪麵麸麩麹麴麺麵麽麼黄黃黉黌黡黶黩黷黪黲黾黽鼋黿鼌鼂鼍鼉鼹鼴齐齊齑齏齶顎齿齒龀齔龁齕龂齗龃齟龄齡龅齙龆齠龇齜龈齦龉齬龊齪龋齲龌齷龙龍龚龔龛龕龟龜';

const S2T = (() => { const m = new Map(); for (let i = 0; i < S2T_PAIRS.length; i += 2) m.set(S2T_PAIRS[i], S2T_PAIRS[i + 1]); return m; })();

// 词级修正：单字转换在这些词上会得到不地道的写法，先整词换掉
const TW_WORDS = [
  ['设置', '設定'], ['皮肤', '皮膚'], ['数据', '資料'], ['内存', '記憶體'],
  ['信息', '資訊'], ['文件', '檔案'], ['目录', '資料夾'], ['网络', '網路'],
  ['视频', '影片'], ['解析度', '解析度'], ['默认', '預設'], ['账号', '帳號'],
  ['登录', '登入'], ['视频', '影片'], ['鼠标', '滑鼠'], ['剪贴板', '剪貼簿'],
  ['打印', '列印'], ['程序', '程式'], ['软件', '軟體'], ['支持', '支援'],
];

function toTW(s) {
  let out = s;
  for (const [a, b] of TW_WORDS) if (out.includes(a)) out = out.split(a).join(b);
  let r = '';
  for (const ch of out) r += S2T.get(ch) || ch;
  return r;
}

// 中文原文 → 英文。表里没有的句子保持中文原样（宁可留着中文，也不翻出一句看不懂的英文）
const EN = {
  // 侧边栏 / 页面标题
  '开始': 'Start', '下载': 'Download', '版本': 'Versions', '联机': 'Multiplayer', '设置': 'Settings',
  '用户': 'Account', '皮肤库': 'Skin library', '官网': 'Website', '仓库': 'Repository',
  '未知错误': 'Unknown error',

  // 通用按钮
  '保存': 'Save', '取消': 'Cancel', '确定': 'OK', '确认': 'Confirm', '关闭': 'Close', '知道了': 'Got it',
  '新增': 'Add', '删除': 'Delete', '复制': 'Copy', '打开': 'Open', '重试': 'Retry',

  // 皮肤库
  '内置': 'Built-in', '细手臂': 'Slim', '粗手臂': 'Classic', '读取中…': 'Loading…',
  '替换当前皮肤': 'Replace current skin', '皮肤库预览': 'Skin library preview',
  '3D 模型': '3D model', '2D 正面像': '2D portrait',
  '库还是空的。点「新增」从电脑里选一张皮肤图加进来。': 'The library is empty. Click "Add" to pick a skin image from your computer.',

  // 设置页
  '全局游戏设置': 'Game', '账号与登录': 'Account & sign-in', '启动器设置': 'Launcher',
  'Java 运行时': 'Java runtime', '数据目录': 'Data folder', '版本隔离': 'Version isolation',
  '游戏内存': 'Game memory', '修复 Ctrl+空格 跳不起来': 'Fix Ctrl+Space not jumping',
  '壁纸': 'Wallpaper', '界面样式': 'Interface style', '关于': 'About',
  '语言': 'Language', '微软 client_id': 'Microsoft client_id', 'CurseForge API Key': 'CurseForge API key',
  '皮肤诊断': 'Skin diagnostics', '更新日志': 'Changelog', '更换壁纸': 'Change wallpaper',
  '打开官网': 'Open website', '复制地址': 'Copy address', '查看诊断': 'View diagnostics',
  '重建皮肤资源包': 'Rebuild skin resource pack', '打开 Azure 申请页': 'Open Azure page',
  '两步就能拿到': 'Two steps', '怎么申请': 'How to apply', '默认': 'Default',
  '液态玻璃（测试）': 'Liquid glass (test)', '立即关闭切换': 'Turn it off now',
  '恢复输入法热键': 'Restore IME hotkey', '切换 Java': 'Switch Java', '迁移': 'Move',
  '已保存，可以登录了': 'Saved — you can sign in now', '已清空': 'Cleared',
  '还没配置，微软登录不可用': 'Not configured — Microsoft sign-in is unavailable',
  '来源：设置页手填': 'Source: entered in settings',
  '来源：package.json（打包后所有用户免填）': 'Source: package.json (pre-baked in this build)',
  '来源：环境变量 AEL_CLIENT_ID': 'Source: environment variable AEL_CLIENT_ID',
  '已配置': 'Configured',

  // 启动页 / 账号
  '微软账户': 'Microsoft account', '离线账户': 'Offline account', '未登录': 'Not signed in',
  '点击管理账号': 'Manage accounts', '点头像添加账号': 'Click the avatar to add an account',
  '按住拖动可以转视角': 'Drag to rotate', '启动': 'Play', '启动中…': 'Starting…',
  '游戏已启动': 'Game launched', '启动失败': 'Launch failed', '看原始日志': 'View raw log',
  '游戏没启动起来': "The game didn't start",
  '皮肤文件缺失，点此去重新选择': 'Skin file missing — click to pick it again',
  '皮肤图片已经不在原来的位置了': 'The skin image is no longer where it was',
  'Java：自动选择': 'Java: auto', '添加离线账户': 'Add offline account',
  '上传皮肤': 'Upload skin', '上传披风': 'Upload cape', '切换模型': 'Switch model',
  '使用皮肤库': 'Use skin library', '重新加载': 'Reload', '复制用户名': 'Copy username',
  '删除账号': 'Delete account', '皮肤与披风': 'Skin & cape', '当前模型：': 'Current model: ',
  'Alex（细手臂）': 'Alex (slim)', 'Steve（粗手臂）': 'Steve (classic)',
  '还差一个 client_id': 'One client_id missing', '打开申请页': 'Open the sign-up page',
  '去设置填': 'Fill it in settings', '复制验证码': 'Copy code', '验证码已复制': 'Code copied',
  '打开浏览器': 'Open browser', '欢迎回来': 'Welcome back',
  '登录失败': 'Sign-in failed', '已更新微软账号凭据': 'Microsoft credentials updated',
  '账号已删除': 'Account deleted', '已复制用户名称': 'Username copied',
  '输入昵称即可创建，皮肤可在账号卡片上更换。': 'Just enter a name to create one. You can change its skin on the account card.',
  '昵称（最多 16 个字符）': 'Name (max 16 characters)',
};

const JA = {
	'开始': '開始',
	'下载': '下載',
	'版本': 'バージョン',
	'联机': 'マルチプレイ',
	'设置': '設定',
	'用户': 'アカウント',
	'皮肤库': 'スキンライブラリ',
	'官网': '公式サイト',
	'仓库': 'リポジトリ',
	'未知错误': '不明なエラー',
	'保存': '保存',
	'取消': 'キャンセル',
	'确定': 'OK',
	'确认': '確認',
	'关闭': '閉じる',
	'知道了': '了解',
	'新增': '追加',
	'删除': '削除',
	'复制': 'コピー',
	'打开': '開く',
	'重试': '再試行',
	'内置': '内蔵',
	'细手臂': 'スリム',
	'粗手臂': 'クラシック',
	'读取中…': '読み込み中…',
	'替换当前皮肤': '現在のスキンを置き換え',
	'皮肤库预览': 'スキンライブラリの表示',
	'3D 模型': '3D モデル',
	'2D 正面像': '2D 正面画像',
	'库还是空的。点「新增」从电脑里选一张皮肤图加进来。': 'ライブラリは空です。「追加」から画像を選んでください。',
	'全局游戏设置': 'ゲーム',
	'账号与登录': 'アカウントとログイン',
	'启动器设置': 'ランチャー',
	'Java 运行时': 'Java ランタイム',
	'数据目录': 'データフォルダ',
	'版本隔离': 'バージョン分離',
	'游戏内存': 'ゲームメモリ',
	'修复 Ctrl+空格 跳不起来': 'Ctrl+スペースでジャンプできない問題を修正',
	'壁纸': '壁紙',
	'界面样式': 'インターフェースのスタイル',
	'关于': 'このアプリについて',
	'语言': '言語',
	'微软 client_id': 'Microsoft client_id',
	'CurseForge API Key': 'CurseForge API キー',
	'皮肤诊断': 'スキン診断',
	'更新日志': '更新履歴',
	'更换壁纸': '壁紙を変更',
	'打开官网': '公式サイトを開く',
	'复制地址': 'アドレスをコピー',
	'查看诊断': '診断を見る',
	'重建皮肤资源包': 'スキンのリソースパックを再構築',
	'打开 Azure 申请页': 'Azure の申請ページを開く',
	'两步就能拿到': '2 ステップ',
	'怎么申请': '申請方法',
	'默认': 'デフォルト',
	'液态玻璃（测试）': 'リキッドグラス（テスト）',
	'立即关闭切换': '今すぐオフにする',
	'恢复输入法热键': 'IME のショートカットを戻す',
	'切换 Java': 'Java を切り替え',
	'迁移': '移動',
	'已保存，可以登录了': '保存しました。ログインできます',
	'已清空': 'クリアしました',
	'还没配置，微软登录不可用': '未設定のため Microsoft ログインは使えません',
	'来源：设置页手填': '取得元：設定で入力',
	'来源：环境变量 AEL_CLIENT_ID': '取得元：環境変数 AEL_CLIENT_ID',
	'已配置': '設定済み',
	'微软账户': 'Microsoft アカウント',
	'离线账户': 'オフラインアカウント',
	'未登录': '未ログイン',
	'点击管理账号': 'アカウント管理',
	'点头像添加账号': 'アバターをクリックしてアカウントを追加',
	'按住拖动可以转视角': 'ドラッグで回転',
	'启动': '起動',
	'启动中…': '起動中…',
	'游戏已启动': 'ゲームを起動しました',
	'启动失败': '起動に失敗しました',
	'看原始日志': '生ログを見る',
	'皮肤文件缺失，点此去重新选择': 'スキンファイルが見つかりません。クリックして選び直してください',
	'皮肤图片已经不在原来的位置了': 'スキン画像が元の場所にありません',
	'Java：自动选择': 'Java：自動',
	'添加离线账户': 'オフラインアカウントを追加',
	'上传皮肤': 'スキンをアップロード',
	'上传披风': 'マントをアップロード',
	'切换模型': 'モデルを切り替え',
	'使用皮肤库': 'スキンライブラリを使う',
	'重新加载': '再読み込み',
	'复制用户名': 'ユーザー名をコピー',
	'删除账号': 'アカウントを削除',
	'皮肤与披风': 'スキンとマント',
	'当前模型：': '現在のモデル：',
	'Alex（细手臂）': 'Alex（スリム）',
	'Steve（粗手臂）': 'Steve（クラシック）',
	'还差一个 client_id': 'client_id がまだありません',
	'打开申请页': '申請ページを開く',
	'去设置填': '設定で入力',
	'复制验证码': 'コードをコピー',
	'验证码已复制': 'コードをコピーしました',
	'打开浏览器': 'ブラウザを開く',
	'欢迎回来': 'おかえりなさい',
	'登录失败': 'ログインに失敗しました',
	'已更新微软账号凭据': 'Microsoft の認証情報を更新しました',
	'账号已删除': 'アカウントを削除しました',
	'已复制用户名称': 'ユーザー名をコピーしました',
	'输入昵称即可创建，皮肤可在账号卡片上更换。': '名前を入れるだけで作成できます。スキンはアカウントカードで変更できます。',
	'昵称（最多 16 个字符）': '名前（16 文字まで）',
};
const KO = {
	'开始': '시작',
	'下载': '다운로드',
	'版本': '버전',
	'联机': '멀티플레이',
	'设置': '설정',
	'用户': '계정',
	'皮肤库': '스킨 라이브러리',
	'官网': '공식 사이트',
	'仓库': '저장소',
	'未知错误': '알 수 없는 오류',
	'保存': '저장',
	'取消': '취소',
	'确定': '확인',
	'确认': '확인',
	'关闭': '닫기',
	'知道了': '알겠습니다',
	'新增': '추가',
	'删除': '삭제',
	'复制': '복사',
	'打开': '열기',
	'重试': '다시 시도',
	'内置': '내장',
	'细手臂': '슬림',
	'粗手臂': '클래식',
	'读取中…': '불러오는 중…',
	'替换当前皮肤': '현재 스킨 바꾸기',
	'皮肤库预览': '스킨 라이브러리 표시',
	'3D 模型': '3D 모델',
	'2D 正面像': '2D 정면 이미지',
	'库还是空的。点「新增」从电脑里选一张皮肤图加进来。': '라이브러리가 비어 있습니다. ‘추가’로 스킨 이미지를 선택하세요.',
	'全局游戏设置': '게임',
	'账号与登录': '계정 및 로그인',
	'启动器设置': '런처',
	'Java 运行时': 'Java 런타임',
	'数据目录': '데이터 폴더',
	'版本隔离': '버전 격리',
	'游戏内存': '게임 메모리',
	'修复 Ctrl+空格 跳不起来': 'Ctrl+Space 점프 안 되는 문제 수정',
	'壁纸': '배경',
	'界面样式': '인터페이스 스타일',
	'关于': '정보',
	'语言': '언어',
	'微软 client_id': 'Microsoft client_id',
	'CurseForge API Key': 'CurseForge API 키',
	'皮肤诊断': '스킨 진단',
	'更新日志': '변경 사항',
	'更换壁纸': '배경 변경',
	'打开官网': '공식 사이트 열기',
	'复制地址': '주소 복사',
	'查看诊断': '진단 보기',
	'重建皮肤资源包': '스킨 리소스 팩 다시 만들기',
	'打开 Azure 申请页': 'Azure 신청 페이지 열기',
	'两步就能拿到': '두 단계',
	'怎么申请': '신청 방법',
	'默认': '기본',
	'液态玻璃（测试）': '리퀴드 글래스(테스트)',
	'立即关闭切换': '지금 끄기',
	'恢复输入法热键': '입력기 단축키 복원',
	'切换 Java': 'Java 전환',
	'迁移': '이동',
	'已保存，可以登录了': '저장했습니다. 이제 로그인할 수 있습니다',
	'已清空': '지웠습니다',
	'还没配置，微软登录不可用': '설정하지 않아 Microsoft 로그인을 쓸 수 없습니다',
	'来源：设置页手填': '출처: 설정에서 입력',
	'来源：环境变量 AEL_CLIENT_ID': '출처: 환경 변수 AEL_CLIENT_ID',
	'已配置': '설정됨',
	'微软账户': 'Microsoft 계정',
	'离线账户': '오프라인 계정',
	'未登录': '로그인 안 됨',
	'点击管理账号': '계정 관리',
	'点头像添加账号': '아바타를 눌러 계정 추가',
	'按住拖动可以转视角': '드래그해서 회전',
	'启动': '실행',
	'启动中…': '실행 중…',
	'游戏已启动': '게임을 실행했습니다',
	'启动失败': '실행 실패',
	'看原始日志': '원본 로그 보기',
	'皮肤文件缺失，点此去重新选择': '스킨 파일이 없습니다. 눌러서 다시 선택하세요',
	'皮肤图片已经不在原来的位置了': '스킨 이미지가 원래 위치에 없습니다',
	'Java：自动选择': 'Java: 자동',
	'添加离线账户': '오프라인 계정 추가',
	'上传皮肤': '스킨 업로드',
	'上传披风': '망토 업로드',
	'切换模型': '모델 전환',
	'使用皮肤库': '스킨 라이브러리 사용',
	'重新加载': '다시 불러오기',
	'复制用户名': '사용자 이름 복사',
	'删除账号': '계정 삭제',
	'皮肤与披风': '스킨 및 망토',
	'当前模型：': '현재 모델: ',
	'Alex（细手臂）': 'Alex(슬림)',
	'Steve（粗手臂）': 'Steve(클래식)',
	'还差一个 client_id': 'client_id가 없습니다',
	'打开申请页': '신청 페이지 열기',
	'去设置填': '설정에서 입력',
	'复制验证码': '코드 복사',
	'验证码已复制': '코드를 복사했습니다',
	'打开浏览器': '브라우저 열기',
	'欢迎回来': '다시 오신 것을 환영합니다',
	'登录失败': '로그인 실패',
	'已更新微软账号凭据': 'Microsoft 인증 정보를 갱신했습니다',
	'账号已删除': '계정을 삭제했습니다',
	'已复制用户名称': '사용자 이름을 복사했습니다',
	'输入昵称即可创建，皮肤可在账号卡片上更换。': '이름만 넣으면 만들어집니다. 스킨은 계정 카드에서 바꿀 수 있습니다.',
	'昵称（最多 16 个字符）': '이름(최대 16자)',
};
const ES = {
	'开始': 'Inicio',
	'下载': 'Descargar',
	'版本': 'Versiones',
	'联机': 'Multijugador',
	'设置': 'Ajustes',
	'用户': 'Cuenta',
	'皮肤库': 'Biblioteca de skins',
	'官网': 'Sitio web',
	'仓库': 'Repositorio',
	'未知错误': 'Error desconocido',
	'保存': 'Guardar',
	'取消': 'Cancelar',
	'确定': 'Aceptar',
	'确认': 'Confirmar',
	'关闭': 'Cerrar',
	'知道了': 'Entendido',
	'新增': 'Añadir',
	'删除': 'Eliminar',
	'复制': 'Copiar',
	'打开': 'Abrir',
	'重试': 'Reintentar',
	'内置': 'Integrado',
	'细手臂': 'Delgado',
	'粗手臂': 'Clásico',
	'读取中…': 'Cargando…',
	'替换当前皮肤': 'Reemplazar skin actual',
	'皮肤库预览': 'Vista de la biblioteca',
	'3D 模型': 'Modelo 3D',
	'2D 正面像': 'Retrato 2D',
	'库还是空的。点「新增」从电脑里选一张皮肤图加进来。': 'La biblioteca está vacía. Pulsa «Añadir» para elegir una imagen.',
	'全局游戏设置': 'Juego',
	'账号与登录': 'Cuenta e inicio de sesión',
	'启动器设置': 'Lanzador',
	'Java 运行时': 'Java',
	'数据目录': 'Carpeta de datos',
	'版本隔离': 'Aislamiento de versión',
	'游戏内存': 'Memoria del juego',
	'修复 Ctrl+空格 跳不起来': 'Arreglar Ctrl+Espacio sin saltar',
	'壁纸': 'Fondo',
	'界面样式': 'Estilo de la interfaz',
	'关于': 'Acerca de',
	'语言': 'Idioma',
	'微软 client_id': 'client_id de Microsoft',
	'CurseForge API Key': 'Clave de API de CurseForge',
	'皮肤诊断': 'Diagnóstico de skins',
	'更新日志': 'Novedades',
	'更换壁纸': 'Cambiar fondo',
	'打开官网': 'Abrir el sitio web',
	'复制地址': 'Copiar dirección',
	'查看诊断': 'Ver diagnóstico',
	'重建皮肤资源包': 'Reconstruir paquete de skins',
	'打开 Azure 申请页': 'Abrir la página de Azure',
	'两步就能拿到': 'Dos pasos',
	'怎么申请': 'Cómo solicitarlo',
	'默认': 'Predeterminado',
	'液态玻璃（测试）': 'Cristal líquido (prueba)',
	'立即关闭切换': 'Desactivar ahora',
	'恢复输入法热键': 'Restaurar atajo del IME',
	'切换 Java': 'Cambiar Java',
	'迁移': 'Mover',
	'已保存，可以登录了': 'Guardado: ya puedes iniciar sesión',
	'已清空': 'Borrado',
	'还没配置，微软登录不可用': 'Sin configurar: el inicio de sesión de Microsoft no está disponible',
	'来源：设置页手填': 'Origen: escrito en los ajustes',
	'来源：环境变量 AEL_CLIENT_ID': 'Origen: variable de entorno AEL_CLIENT_ID',
	'已配置': 'Configurado',
	'微软账户': 'Cuenta de Microsoft',
	'离线账户': 'Cuenta sin conexión',
	'未登录': 'Sin sesión',
	'点击管理账号': 'Gestionar cuentas',
	'点头像添加账号': 'Pulsa el avatar para añadir una cuenta',
	'按住拖动可以转视角': 'Arrastra para girar',
	'启动': 'Jugar',
	'启动中…': 'Iniciando…',
	'游戏已启动': 'Juego iniciado',
	'启动失败': 'Error al iniciar',
	'看原始日志': 'Ver registro original',
	'皮肤文件缺失，点此去重新选择': 'Falta el archivo de skin: pulsa para elegirlo otra vez',
	'皮肤图片已经不在原来的位置了': 'La imagen del skin ya no está donde estaba',
	'Java：自动选择': 'Java: automático',
	'添加离线账户': 'Añadir cuenta sin conexión',
	'上传皮肤': 'Subir skin',
	'上传披风': 'Subir capa',
	'切换模型': 'Cambiar modelo',
	'使用皮肤库': 'Usar la biblioteca',
	'重新加载': 'Recargar',
	'复制用户名': 'Copiar nombre',
	'删除账号': 'Eliminar cuenta',
	'皮肤与披风': 'Skin y capa',
	'当前模型：': 'Modelo actual: ',
	'Alex（细手臂）': 'Alex (delgado)',
	'Steve（粗手臂）': 'Steve (clásico)',
	'还差一个 client_id': 'Falta un client_id',
	'打开申请页': 'Abrir la página de registro',
	'去设置填': 'Rellenarlo en ajustes',
	'复制验证码': 'Copiar código',
	'验证码已复制': 'Código copiado',
	'打开浏览器': 'Abrir navegador',
	'欢迎回来': 'Bienvenido de nuevo',
	'登录失败': 'Error al iniciar sesión',
	'已更新微软账号凭据': 'Credenciales de Microsoft actualizadas',
	'账号已删除': 'Cuenta eliminada',
	'已复制用户名称': 'Nombre copiado',
	'输入昵称即可创建，皮肤可在账号卡片上更换。': 'Solo escribe un nombre. El skin se cambia en la tarjeta de la cuenta.',
	'昵称（最多 16 个字符）': 'Nombre (máx. 16 caracteres)',
};
const RU = {
	'开始': 'Играть',
	'下载': 'Загрузка',
	'版本': 'Версии',
	'联机': 'Сетевая игра',
	'设置': 'Настройки',
	'用户': 'Аккаунт',
	'皮肤库': 'Библиотека скинов',
	'官网': 'Сайт',
	'仓库': 'Репозиторий',
	'未知错误': 'Неизвестная ошибка',
	'保存': 'Сохранить',
	'取消': 'Отмена',
	'确定': 'ОК',
	'确认': 'Подтвердить',
	'关闭': 'Закрыть',
	'知道了': 'Понятно',
	'新增': 'Добавить',
	'删除': 'Удалить',
	'复制': 'Копировать',
	'打开': 'Открыть',
	'重试': 'Повторить',
	'内置': 'Встроенный',
	'细手臂': 'Тонкий',
	'粗手臂': 'Классический',
	'读取中…': 'Загрузка…',
	'替换当前皮肤': 'Заменить текущий скин',
	'皮肤库预览': 'Вид библиотеки',
	'3D 模型': '3D-модель',
	'2D 正面像': '2D-портрет',
	'库还是空的。点「新增」从电脑里选一张皮肤图加进来。': 'Библиотека пуста. Нажмите «Добавить», чтобы выбрать изображение.',
	'全局游戏设置': 'Игра',
	'账号与登录': 'Аккаунт и вход',
	'启动器设置': 'Лаунчер',
	'Java 运行时': 'Java',
	'数据目录': 'Папка данных',
	'版本隔离': 'Изоляция версий',
	'游戏内存': 'Память игры',
	'修复 Ctrl+空格 跳不起来': 'Исправить Ctrl+Пробел (не прыгает)',
	'壁纸': 'Обои',
	'界面样式': 'Стиль интерфейса',
	'关于': 'О программе',
	'语言': 'Язык',
	'微软 client_id': 'client_id Microsoft',
	'CurseForge API Key': 'Ключ API CurseForge',
	'皮肤诊断': 'Диагностика скинов',
	'更新日志': 'История изменений',
	'更换壁纸': 'Сменить обои',
	'打开官网': 'Открыть сайт',
	'复制地址': 'Копировать адрес',
	'查看诊断': 'Открыть диагностику',
	'重建皮肤资源包': 'Пересобрать пакет скинов',
	'打开 Azure 申请页': 'Открыть страницу Azure',
	'两步就能拿到': 'Два шага',
	'怎么申请': 'Как получить',
	'默认': 'По умолчанию',
	'液态玻璃（测试）': 'Жидкое стекло (тест)',
	'立即关闭切换': 'Выключить сейчас',
	'恢复输入法热键': 'Вернуть горячую клавишу IME',
	'切换 Java': 'Сменить Java',
	'迁移': 'Переместить',
	'已保存，可以登录了': 'Сохранено — можно входить',
	'已清空': 'Очищено',
	'还没配置，微软登录不可用': 'Не настроено — вход Microsoft недоступен',
	'来源：设置页手填': 'Источник: введено в настройках',
	'来源：环境变量 AEL_CLIENT_ID': 'Источник: переменная AEL_CLIENT_ID',
	'已配置': 'Настроено',
	'微软账户': 'Учётная запись Microsoft',
	'离线账户': 'Автономный аккаунт',
	'未登录': 'Вход не выполнен',
	'点击管理账号': 'Управление аккаунтами',
	'点头像添加账号': 'Нажмите на аватар, чтобы добавить аккаунт',
	'按住拖动可以转视角': 'Перетащите, чтобы повернуть',
	'启动': 'Запустить',
	'启动中…': 'Запуск…',
	'游戏已启动': 'Игра запущена',
	'启动失败': 'Не удалось запустить',
	'看原始日志': 'Открыть исходный лог',
	'皮肤文件缺失，点此去重新选择': 'Файл скина не найден — нажмите, чтобы выбрать снова',
	'皮肤图片已经不在原来的位置了': 'Изображение скина больше не на прежнем месте',
	'Java：自动选择': 'Java: авто',
	'添加离线账户': 'Добавить автономный аккаунт',
	'上传皮肤': 'Загрузить скин',
	'上传披风': 'Загрузить плащ',
	'切换模型': 'Сменить модель',
	'使用皮肤库': 'Открыть библиотеку скинов',
	'重新加载': 'Обновить',
	'复制用户名': 'Копировать имя',
	'删除账号': 'Удалить аккаунт',
	'皮肤与披风': 'Скин и плащ',
	'当前模型：': 'Текущая модель: ',
	'Alex（细手臂）': 'Alex (тонкая)',
	'Steve（粗手臂）': 'Steve (классическая)',
	'还差一个 client_id': 'Не хватает client_id',
	'打开申请页': 'Открыть страницу регистрации',
	'去设置填': 'Ввести в настройках',
	'复制验证码': 'Копировать код',
	'验证码已复制': 'Код скопирован',
	'打开浏览器': 'Открыть браузер',
	'欢迎回来': 'С возвращением',
	'登录失败': 'Не удалось войти',
	'已更新微软账号凭据': 'Данные Microsoft обновлены',
	'账号已删除': 'Аккаунт удалён',
	'已复制用户名称': 'Имя скопировано',
	'输入昵称即可创建，皮肤可在账号卡片上更换。': 'Достаточно ввести имя. Скин меняется на карточке аккаунта.',
	'昵称（最多 16 个字符）': 'Имя (до 16 символов)',
};
const FR = {
	'开始': 'Jouer',
	'下载': 'Télécharger',
	'版本': 'Versions',
	'联机': 'Multijoueur',
	'设置': 'Réglages',
	'用户': 'Compte',
	'皮肤库': 'Bibliothèque de skins',
	'官网': 'Site web',
	'仓库': 'Dépôt',
	'未知错误': 'Erreur inconnue',
	'保存': 'Enregistrer',
	'取消': 'Annuler',
	'确定': 'OK',
	'确认': 'Confirmer',
	'关闭': 'Fermer',
	'知道了': 'Compris',
	'新增': 'Ajouter',
	'删除': 'Supprimer',
	'复制': 'Copier',
	'打开': 'Ouvrir',
	'重试': 'Réessayer',
	'内置': 'Intégré',
	'细手臂': 'Fin',
	'粗手臂': 'Classique',
	'读取中…': 'Chargement…',
	'替换当前皮肤': 'Remplacer le skin actuel',
	'皮肤库预览': 'Aperçu de la bibliothèque',
	'3D 模型': 'Modèle 3D',
	'2D 正面像': 'Portrait 2D',
	'库还是空的。点「新增」从电脑里选一张皮肤图加进来。': 'La bibliothèque est vide. Cliquez sur « Ajouter » pour choisir une image.',
	'全局游戏设置': 'Jeu',
	'账号与登录': 'Compte et connexion',
	'启动器设置': 'Lanceur',
	'Java 运行时': 'Java',
	'数据目录': 'Dossier de données',
	'版本隔离': 'Isolation des versions',
	'游戏内存': 'Mémoire du jeu',
	'修复 Ctrl+空格 跳不起来': 'Corriger Ctrl+Espace (saut)',
	'壁纸': 'Fond d\'écran',
	'界面样式': 'Style de l\'interface',
	'关于': 'À propos',
	'语言': 'Langue',
	'微软 client_id': 'client_id Microsoft',
	'CurseForge API Key': 'Clé API CurseForge',
	'皮肤诊断': 'Diagnostic des skins',
	'更新日志': 'Nouveautés',
	'更换壁纸': 'Changer le fond',
	'打开官网': 'Ouvrir le site',
	'复制地址': 'Copier l\'adresse',
	'查看诊断': 'Voir le diagnostic',
	'重建皮肤资源包': 'Reconstruire le pack de skins',
	'打开 Azure 申请页': 'Ouvrir la page Azure',
	'两步就能拿到': 'Deux étapes',
	'怎么申请': 'Comment l\'obtenir',
	'默认': 'Par défaut',
	'液态玻璃（测试）': 'Verre liquide (test)',
	'立即关闭切换': 'Désactiver maintenant',
	'恢复输入法热键': 'Restaurer le raccourci IME',
	'切换 Java': 'Changer de Java',
	'迁移': 'Déplacer',
	'已保存，可以登录了': 'Enregistré — vous pouvez vous connecter',
	'已清空': 'Effacé',
	'还没配置，微软登录不可用': 'Non configuré — connexion Microsoft indisponible',
	'来源：设置页手填': 'Source : saisi dans les réglages',
	'来源：环境变量 AEL_CLIENT_ID': 'Source : variable AEL_CLIENT_ID',
	'已配置': 'Configuré',
	'微软账户': 'Compte Microsoft',
	'离线账户': 'Compte hors ligne',
	'未登录': 'Non connecté',
	'点击管理账号': 'Gérer les comptes',
	'点头像添加账号': 'Cliquez sur l\'avatar pour ajouter un compte',
	'按住拖动可以转视角': 'Glissez pour faire tourner',
	'启动': 'Lancer',
	'启动中…': 'Lancement…',
	'游戏已启动': 'Jeu lancé',
	'启动失败': 'Échec du lancement',
	'看原始日志': 'Voir le journal brut',
	'皮肤文件缺失，点此去重新选择': 'Fichier de skin introuvable — cliquez pour le choisir',
	'皮肤图片已经不在原来的位置了': 'L\'image du skin n\'est plus au même endroit',
	'Java：自动选择': 'Java : auto',
	'添加离线账户': 'Ajouter un compte hors ligne',
	'上传皮肤': 'Importer un skin',
	'上传披风': 'Importer une cape',
	'切换模型': 'Changer de modèle',
	'使用皮肤库': 'Utiliser la bibliothèque',
	'重新加载': 'Recharger',
	'复制用户名': 'Copier le pseudo',
	'删除账号': 'Supprimer le compte',
	'皮肤与披风': 'Skin et cape',
	'当前模型：': 'Modèle actuel : ',
	'Alex（细手臂）': 'Alex (fin)',
	'Steve（粗手臂）': 'Steve (classique)',
	'还差一个 client_id': 'Il manque un client_id',
	'打开申请页': 'Ouvrir la page d\'inscription',
	'去设置填': 'À saisir dans les réglages',
	'复制验证码': 'Copier le code',
	'验证码已复制': 'Code copié',
	'打开浏览器': 'Ouvrir le navigateur',
	'欢迎回来': 'Bon retour',
	'登录失败': 'Échec de la connexion',
	'已更新微软账号凭据': 'Identifiants Microsoft mis à jour',
	'账号已删除': 'Compte supprimé',
	'已复制用户名称': 'Pseudo copié',
	'输入昵称即可创建，皮肤可在账号卡片上更换。': 'Entrez un nom pour le créer. Le skin se change sur la carte du compte.',
	'昵称（最多 16 个字符）': 'Nom (16 caractères max)',
};

const DICTS = { en: EN, ja: JA, ko: KO, es: ES, ru: RU, fr: FR };

const SKIP_SELECTOR = 'pre, code, .log, .md, .changelog, .skin-name, [data-no-i18n]';

/** 把一句话翻成当前语言；表里查不到就退到英文，再查不到保留中文原样 */
export function t(s) {
  const src = String(s == null ? '' : s);
  if (current === 'zh-CN') return src;
  if (current === 'zh-TW') return toTW(src);
  const key = src.trim();
  const dict = DICTS[current] || EN;
  const hit = dict[key] !== undefined ? dict[key] : EN[key];
  return hit === undefined ? src : src.replace(key, hit);
}

function translateNode(node) {
  const raw = node.nodeValue;
  if (!raw || !/[\u4e00-\u9fff]/.test(raw)) return;
  const trimmed = raw.trim();
  if (!trimmed) return;
  const parent = node.parentElement;
  if (parent && parent.closest(SKIP_SELECTOR)) return;
  const out = t(trimmed);
  if (out === trimmed) return;
  const next = raw.replace(trimmed, out);
  if (next !== raw) node.nodeValue = next;
}

function translateAttrs(root) {
  const els = root.matches && root.matches('[title],[placeholder]') ? [root] : [];
  els.push(...root.querySelectorAll('[title],[placeholder]'));
  for (const el of els) {
    for (const attr of ['title', 'placeholder']) {
      const v = el.getAttribute(attr);
      if (!v || !/[\u4e00-\u9fff]/.test(v)) continue;
      if (el.closest && el.closest(SKIP_SELECTOR)) continue;
      const out = t(v.trim());
      if (out !== v.trim()) el.setAttribute(attr, out);
    }
  }
}

/** 刷一整块 DOM（默认整页）。切语言和每次渲染新节点后都调它 */
export function translateDom(root = document.body) {
  if (!root) return;
  if (current === 'zh-CN') return;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, null);
  const nodes = [];
  while (walker.nextNode()) nodes.push(walker.currentNode);
  for (const n of nodes) translateNode(n);
  try { translateAttrs(root.nodeType === 1 ? root : document.body); } catch {}
}

let observer = null;
/** 盯着 DOM 变化：页面重新渲染出来的新文字自动跟上当前语言 */
export function watchDom() {
  if (observer) observer.disconnect();
  observer = new MutationObserver((records) => {
    if (current === 'zh-CN') return;
    for (const r of records) {
      if (r.type === 'characterData') translateNode(r.target);
      else for (const n of r.addedNodes) {
        if (n.nodeType === 3) translateNode(n);
        else if (n.nodeType === 1) translateDom(n);
      }
    }
  });
  observer.observe(document.body, { childList: true, subtree: true, characterData: true });
}

/** 切语言：存进 config，整页立即重刷 */
export async function applyLang(id, { persist = true } = {}) {
  // 'auto' = 跟随系统：存的是 auto，实际用哪套每次启动现算
  const isAuto = id === 'auto';
  const next = isAuto ? detectLang() : (LANGS.some((l) => l.id === id) ? id : 'zh-CN');
  if (next === current && !isAuto) { translateDom(); return next; }
  const prev = current;
  current = next;
  document.documentElement.lang = LANG_TAG[next] || next;
  if (persist) { try { await window.ael.setConfig('language', isAuto ? 'auto' : next); } catch {} }
  // 表是按中文原文建的：只有「从简体出发」才能就地替换文字。
  // 从任何非简体切到另一种语言（繁→简、en→ja…），原文已经不在页面上了，只能整页重画。
  if (prev !== 'zh-CN') {
    try { await window.dispatchEvent(new CustomEvent('ael:relanguage')); } catch {}
  } else {
    translateDom();
  }
  return next;
}

/** 系统语言 → 我们支持的那几个。匹配不上就英文（跟"面向世界"的默认一致） */
export function detectLang() {
  const raw = String((typeof navigator !== 'undefined' && navigator.language) || 'en').toLowerCase();
  if (raw.startsWith('zh')) {
    return /(tw|hk|mo|hant)/.test(raw) ? 'zh-TW' : 'zh-CN';
  }
  const short = raw.split('-')[0];
  const hit = LANGS.find((l) => l.id === short);
  return hit ? hit.id : 'en';
}

/** id 可以是具体语言，也可以是 'auto'（跟随系统） */
export function initLang(id) {
  const want = id === 'auto' ? detectLang() : id;
  current = LANGS.some((l) => l.id === want) ? want : 'zh-CN';
  document.documentElement.lang = LANG_TAG[current] || current;
  watchDom();
  translateDom();
}
