import type { FieldGuideEntryContent } from './fieldGuideEntryContent';
import type { FieldGuideLaunchEntryId } from '../domain/fieldGuideTypes';

/**
 * The Tagalog reading content a farmer sees when Wika is Tagalog. Same ids, same sections and the
 * same cautious rules as the English text: recognition, monitoring, sanitation and reporting only,
 * no product, no dose, and nothing that reads as a confirmed diagnosis. Written in plain words a
 * farmer uses in the field; the three disease names (Mosaic, Rust, Smut) and RSSI stay as the
 * names on the app's results so a farmer can match what they read to what they scanned.
 */
export type FieldGuideEntryContentTl = Pick<
  FieldGuideEntryContent,
  | 'shortName'
  | 'summary'
  | 'signs'
  | 'whereToLook'
  | 'impact'
  | 'conditionLabel'
  | 'prevention'
  | 'management'
  | 'detail'
  | 'guide'
> & {
  displayName: string;
  /** What the app looks for, in plain words, for the "What the app looks for" line. */
  appObservation: string | null;
};

export const fieldGuideEntryContentTl: Record<FieldGuideLaunchEntryId, FieldGuideEntryContentTl> = {
  healthy: {
    displayName: 'Malusog na tubo',
    shortName: 'Malusog',
    summary: 'Malakas na halaman na walang nakikitang palatandaan ng sakit o pinsala ng peste.',
    conditionLabel: 'Batayan ng malusog na tubo',
    appObservation: 'Pantay na luntiang dahon na walang batik, guhit o kakaibang kulay.',
    signs: [
      'Tuwid na kumpol na may ilang matitibay na usbong.',
      'Mahahaba at pantay na luntiang dahon na may normal na luntiang gitnang ugat; mga sampung luntiang dahon sa isang hinog na tangkay.',
      'Salitang-salitang dahon paakyat sa tangkay, na maayos ang yakap ng balat ng dahon.',
      'Normal na bumubuka ang mga bagong dahon sa dulo, hindi pilipit o nagkukumpulan.',
      'Normal ang pagitan ng mga buko para sa barayti.',
    ],
    whereToLook: 'Tingnan ang buong kumpol: unahin ang dulo sa itaas, saka ang gitna at ibabang dahon.',
    impact:
      'Ito ang batayan na pinaghahambingan mo ng iba pang halaman. Kapag alam mo kung ano ang malusog na tubo, mas madaling makilala ang iba pang problema, at hindi ginagamot ang malusog na bukid nang walang dahilan.',
    prevention: [
      'Gumamit ng tanim mula sa malusog at nasuring bukid.',
      'Panatilihing bukas ang mga kanal para hindi tumigil ang tubig sa bukid.',
      'Tanggalin agad ang damo bago nito maagawan ng sustansya ang batang tubo.',
      'Maglakad sa bukid kada buwan para makita ang pagbabago habang maliit pa ito.',
    ],
    management: [
      'Panatilihing maayos ang daluyan ng tubig at walang damo ang bukid.',
      'Maglakad sa bukid kada buwan para agad mapansin ang pagbabago.',
      'Gumamit ng tanim mula sa malusog na bukid.',
      'Magtanong sa agriculture officer kung mukhang malusog ang tubo pero mababa ang ani ng buong bukid.',
    ],
    detail:
      'Hindi pagsusuri ng kalusugan ang kulay ng tangkay. Maaaring luntian, pula o lila ang malusog na tubo depende sa barayti at sa dami ng sikat ng araw, kaya hatulan ang halaman sa hugis nito, sa mga dahon, at sa pantay na paglaki, hindi sa kulay lang. May mga sakit na hindi nakikita, o hindi masasabing wala, sa tingin lang.',
    guide: {
      intro:
        'Ang malusog na tubo ang batayan ng apat pang gabay. Ipinapaliwanag dito kung ano ang normal na paglaki, ano ang masasabi at hindi masasabi ng resultang "Malusog" sa app, at ang mga gawaing nagpapanatiling maayos ng bukid.',
      sections: [
        {
          id: 'what-healthy-looks-like',
          heading: 'Ano ang itsura ng malusog na paglaki',
          paragraphs: [
            'Ang malusog na kumpol ay tuwid at may ilang matitibay na usbong, hindi iisang payat na tangkay. Salitang-salita ang mga dahon paakyat sa tangkay, maayos ang yakap ng balat ng dahon, at malinis na bumubuka ang bagong dahon sa dulo.',
            'Sa hinog na tangkay, mga sampung luntiang dahon ang inaasahan. Nag-iiba ang haba ng buko at kulay ng tangkay ayon sa barayti, edad at sikat ng araw, kaya hindi ito mapagkakatiwalaang batayan nang mag-isa.',
            'Ihambing ang mga halaman sa iisang bukid at iisang barayti. Ang isang kakaibang halaman ay dahilan para tingnan nang mas malapit, hindi para gamutin ang buong bukid.',
          ],
        },
        {
          id: 'what-the-app-can-say',
          heading: 'Ano ang masasabi ng resultang "Malusog" sa app',
          paragraphs: [
            'Ang app ay tumitingin sa itsura ng dahon. Ang ibig sabihin ng "Malusog" ay mukhang malusog ang dahon sa larawan. Hindi ito pagsusuri sa laboratoryo at hindi nito masasabing wala nang sakit ang halaman.',
            'Maraming malalang sakit ng tubo ang hindi nakikita o halos hindi nakikita sa umpisa, at ang larawan ng isang dahon ay walang sinasabi tungkol sa ugat, lupa o iba pang bahagi ng bukid.',
            'Kung mukhang malusog sa telepono pero mababa ang ani, mas malamang na lupa, tubig, barayti o hindi nakikitang sakit ang dahilan. Itanong ito sa agriculture officer.',
          ],
        },
        {
          id: 'keeping-a-block-healthy',
          heading: 'Pagpapanatiling malusog ng bukid',
          paragraphs: [
            'Magsimula sa tanim na galing sa malusog at nasuring bukid. Karamihan ng sakit ng tubo ay dala ng itinanim na tubo, kaya ang malinis na binhi ang pinakamurang proteksyon.',
            'Panatilihing bukas ang mga kanal, tanggalin agad ang damo, at maglakad sa bukid kada buwan. Ang regular na paglalakad ang dahilan kung bakit napapansin sa tamang oras ang maliit na problema.',
            'Magtanong sa agriculture officer tungkol sa lupa at pataba para sa inyong lugar. Walang ibinibigay na dami ang gabay na ito dahil nakadepende iyon sa pagsusuri ng lupa at sa lokal na rekomendasyon.',
          ],
        },
        {
          id: 'when-to-ask-for-help',
          heading: 'Kailan hihingi ng tulong',
          paragraphs: [
            'Humingi ng tulong kung mas mababa sa nakagawian ang ani ng buong bukid, kung hindi pantay ang paglaki nang walang malinaw na dahilan, o kung nag-iiba ang kulay ng dahon sa maraming halaman at hindi lang sa ilan.',
            'Dalhin ang pangalan ng bukid, ang barayti, ang petsa ng pagtatanim, at ilang larawan, kasama ang ilalim ng mga dahon. Iyon ang dahilan kung bakit may silbi ang pagbisita.',
          ],
        },
      ],
    },
  },
  mosaic: {
    displayName: 'Mosaic',
    shortName: 'Mosaic',
    summary: 'Hindi pantay na mapusyaw at luntiang batik sa dahon, pinakamalinaw sa mga batang dahon.',
    conditionLabel: 'Sakit na dala ng virus',
    appObservation: 'Mga guhit o tagpi-tagping mapusyaw na berde o madilaw sa dahon, halo ng normal na berde.',
    signs: [
      'Mga guhit o tagpi ng normal na berde sa gitna ng mapusyaw na berde o madilaw na bahagi.',
      'Pinakamalinaw ang batik sa mga batang dahon, madalas malapit sa puno ng dahon.',
      'Mahinang paglaki at mas payat na tangkay sa mga barayting madaling tablan.',
      'Hindi pantay ang kulay ng dahon mula halaman hanggang halaman sa buong bukid.',
    ],
    whereToLook: 'Mga batang dahon, lalo na malapit sa puno ng dahon.',
    impact:
      'Binabawasan ng Mosaic ang paglaki ng halaman at ang asukal na nagagawa nito. Walang gamot na pang-spray na nakapagpapagaling ng halamang may sakit na.',
    prevention: [
      'Magtanim ng barayting matibay laban sa sakit at inirekomenda sa inyong lugar.',
      'Kumuha lang ng tanim mula sa malinis at nasuring pinagkukunan ng binhi.',
      'Huwag kumuha ng tanim mula sa bukid na may Mosaic.',
      'Panatilihing walang damo, at iwasang magtanim ng mais o sorghum sa tabi ng tubo.',
    ],
    management: [
      'Magtanim ng inirekomendang barayti na angkop sa inyong lugar.',
      'Kumuha ng tanim mula sa malinis na pinagkukunan ng binhi, hindi kailanman sa bukid na may Mosaic.',
      'Tanggalin agad at sirain ang mga halamang malala na ang apekto.',
      'Panatilihing walang damo sa paligid ng bukid dahil dito nagtatago ang aphid na nagdadala ng virus.',
      'Magtanong sa opisina bago palitan ang isang bukid, dahil mas mahalaga ang tamang barayti kaysa sa iba pa.',
    ],
    detail:
      'Ang Mosaic ay sanhi ng mga virus na dala ng aphid mula halaman hanggang halaman, at ng pagtatanim ng may sakit na tubo. Maaaring magmukhang katulad nito ang pinsala ng lamig at ilang ibang problema, kaya huwag ituring na patunay ang isang batik-batik na dahon. Dahil kumakalat ito sa tanim, ang pinakamakatutulong na magagawa ng magsasaka ay panatilihing malinis at hiwalay ang binhing tubo sa bukid na pinagaanihan.',
    guide: {
      intro:
        'Ang Mosaic ay sakit na dala ng virus. Ipinapaliwanag dito kung ano ang ibig sabihin ng batik, paano gumagalaw ang virus sa isang sakahan, at bakit malinis na tanim at matibay na barayti ang sagot, hindi spray.',
      sections: [
        {
          id: 'what-mosaic-is',
          heading: 'Ano ang Mosaic',
          paragraphs: [
            'Lumilitaw ang Mosaic bilang hindi pantay na tagpi ng mapusyaw na berde, dilaw at normal na berde sa dahon. Malambot ang gilid ng mga tagpi, hindi matalim ang linya, at karaniwang pinakamalinaw sa mga bata at mabilis lumaking dahon.',
            'Nawawala ang batik habang tumatanda ang dahon, at iba-iba ang itsura nito sa bawat barayti. Ang barayting pula o lila ang tangkay ay maaaring magpakita pa ng batik sa tangkay.',
            'Ang Mosaic ay sanhi ng mga virus. Higit sa isang virus ang maaaring magpakita ng ganitong batik, kaya hindi kayang tiyakin ng larawan kung alin ang naroon.',
          ],
        },
        {
          id: 'how-it-spreads',
          heading: 'Paano ito kumakalat',
          paragraphs: [
            'Gumagalaw ang virus sa dalawang pangunahing paraan: sa pamamagitan ng may sakit na tanim, at ng aphid na kumain sa halamang may sakit bago lumipat sa malusog.',
            'Dahil nasa loob ng tubo ang virus, ang itinanim na may sakit na tangkay ay magiging may sakit na kumpol. Ang kumpol na iyon ang pagmumulan ng virus na dadalhin ng aphid sa iba.',
            'Hindi kumakalat ang Mosaic sa itak o sa harvester. Pinakamabilis itong kumalat kapag sabay ang paglaki ng batang tubo at ang pagdami ng aphid.',
          ],
        },
        {
          id: 'what-it-can-be-confused-with',
          heading: 'Ano ang maaaring mapagkamalan dito',
          paragraphs: [
            'Ang pinsala ng lamig, kulang sa sustansya at iba pang sakit na dala ng virus ay maaari ding magpamaputla o magpabatik sa dahon. Kapag lumitaw ang palatandaan pagkatapos ng malamig na panahon, mabuting maghintay at tingnan muli bago kumilos.',
            'Ituring ang batik-batik na dahon bilang dahilan para suriin ang bukid, hindi bilang tiyak na diagnosis. Kung mahalaga ang sanhi para sa desisyon sa binhi, magtanong sa agriculture officer.',
          ],
        },
        {
          id: 'prevention',
          heading: 'Pag-iwas',
          paragraphs: [
            'Ang matibay na barayti at walang sakit na tanim ang gumagawa ng karamihan ng trabaho. Walang barayting ligtas na ligtas, kaya sabay na ginagamit ang malinis na binhi at matibay na barayti, hindi isa lang.',
            'Panatilihing walang damo ang bukid at pilapil, at iwasang magtanim ng mais o sorghum sa tabi ng tubo. Maaaring tirahan ng virus at ng aphid na nagdadala nito ang mga damong iyon.',
            'Madalas na suriin ang taniman ng binhi at agad tanggalin ang kumpol na may sakit habang kakaunti pa ito.',
          ],
        },
        {
          id: 'management-and-limits',
          heading: 'Paggamot at ang limitasyon nito',
          paragraphs: [
            'Walang spray na nakapagpapagaling ng halamang may virus na. Hindi mapagkakatiwalaang paraan ang insecticide para pigilan ang aphid, kaya hindi ito inirerekomenda rito bilang panlunas sa Mosaic.',
            'Ang pagbunot sa mga kumpol na may sakit ay makatutulong sa taniman ng binhi na kakaunti ang sakit. Sa bukid na malawak na ang sakit, bihira itong sapat.',
            'Ang pangmatagalang sagot ay lumipat sa mas matibay na barayti at magtanim muli ng malinis na binhi. Magtanong sa opisina bago palitan ang bukid, dahil mas mahalaga ang pagpili ng barayti kaysa sa anumang iisang gawain.',
          ],
        },
        {
          id: 'what-the-app-reports',
          heading: 'Ano ang sinasabi ng app',
          paragraphs: [
            'Maaaring ipakita ng app ang batik na parang Mosaic bilang isang posibleng kondisyon. Hindi nito kayang subukan ang virus, pangalanan ang virus, o sabihin kung gaano kalala ang sakit sa bukid.',
            'Gamitin ang resulta para magpasya kung saan titingin pa. Ang tiyak na sagot ay nangangailangan ng sample ng halaman at laboratoryo o agriculture officer.',
          ],
        },
      ],
    },
  },
  rust: {
    displayName: 'Kalawang (Rust)',
    shortName: 'Kalawang',
    summary: 'Hugis-itlog na kahel hanggang kayumangging butlig, kadalasan sa ilalim ng dahon.',
    conditionLabel: 'Sakit na dala ng fungus',
    appObservation: 'Mga kulay-kalawang o kahel-kayumangging batik o butlig sa dahon, higit sa ilalim.',
    signs: [
      'Maliliit na dilaw na batik muna, saka mga hugis-itlog na butlig na 2 hanggang 10 mm ang haba sa ilalim ng dahon.',
      'Kahel na alikabok na natatanggal kapag kinuskos.',
      'Nagkukumpulan ang mga butlig at nagdudugtong hanggang matuyo at masunog ang bahagi ng dahon.',
      'Sa malalang taon, mukhang sunog ang taniman mula sa ibaba paakyat.',
    ],
    whereToLook: 'Ang ilalim ng dahon; pinakamadaling makita sa mas bata at itaas na dahon.',
    impact:
      'Pinapatay ng malalang Kalawang ang bahagi ng dahong kailangan ng halaman para lumaki, kaya bumababa ang tonelada at ang asukal. Sa mga barayting madaling tablan, maaaring malaki ang lugi.',
    prevention: [
      'Magtanim ng barayting matibay sa Kalawang na inirekomenda sa inyong lugar.',
      'Magtanim ng ilang barayti sa buong sakahan sa halip na iisa lang.',
      'Tingnan ang ilalim ng dahon kapag mainit at mahalumigmig ang panahon.',
      'Itala kung aling mga barayti ang tinatamaan ng Kalawang sa inyong bukid.',
    ],
    management: [
      'Magtanim ng inirekomendang barayting matibay.',
      'Paghaluin ang mga barayti sa halip na iisa sa buong sakahan, dahil maaaring magbago ang fungus at madaig ang katatagan ng barayti.',
      'Maglakad sa bukid kapag mainit at maulan ang panahon at tingnan ang ilalim ng mga dahon.',
      'Iulat sa agriculture officer ang biglaan at malalang pagkalat, dahil ang bilis ng aksyon ang nagpapasya kung may magagawa pa.',
      'Huwag asahang malinis na tanim lang ang sasagot sa Kalawang, dahil hangin ang nagdadala ng fungus at tumatama ito sa mga dahon.',
    ],
    detail:
      'May dalawang uri ng Kalawang sa tubo, at magkahawig ang itsura. Ang orange rust ay may mas sariwang kahel na butlig na karaniwang mas maikli, nagkukumpulan, at mas malapit sa puno ng dahon. Ang brown rust ay mas maitim, mas mahaba, mas pantay ang kalat, at mas malapit sa dulo ng dahon. Kung hindi ka sigurado kung alin ito, sabihin iyon sa ulat dahil nagbabago ang payo ng opisina batay rito. May mga barayting matibay sa isa pero hindi sa isa.',
    guide: {
      intro:
        'Ang Kalawang ay sakit na dala ng fungus na lumilitaw bilang butlig sa dahon. Ipinapaliwanag dito ang dalawang karaniwang uri, bakit "Rust" lang ang sinasabi ng app, at kung ano talaga ang nagpoprotekta sa bukid.',
      sections: [
        {
          id: 'two-rusts',
          heading: 'Dalawang Kalawang, iisang pangalan',
          paragraphs: [
            'May dalawang karaniwang Kalawang ang tubo: ang brown rust at ang orange rust. Magkaibang fungus ang sanhi nila, at ang isang barayti ay maaaring matibay sa isa pero hindi sa isa.',
            'Parehong nagsisimula sa maliliit na dilaw na batik na humahaba bilang guhit sa dahon. Pagkatapos ay pumuputok sa ibabaw ng dahon ang mga spora, kadalasan sa ilalim, kaya magaspang at mukhang maalikabok.',
            'Isang kondisyon lang ang ipinapakita ng app na "Rust". Hindi nito pinagkakaiba ang brown rust at orange rust, at walang nasa pahinang ito na dapat unawaing ginagawa iyon ng app.',
          ],
        },
        {
          id: 'telling-them-apart',
          heading: 'Pagkakaiba ng brown rust at orange rust',
          paragraphs: [
            'Mga palatandaang pang-aral ito, hindi diagnosis. Ang butlig ng orange rust ay kahel hanggang kahel-kayumanggi kapag sariwa, karaniwang mas maikli, madalas magkakagrupo, at mas malapit sa puno ng dahon. Pabor dito ang mainit, maulan at mahalumigmig na panahon.',
            'Ang butlig ng brown rust ay mas maitim na kayumangging kanela, mas mahaba at mas pantay ang kalat, at mas malapit sa dulo ng dahon. Pabor dito ang malamig na gabing may hamog na sinusundan ng mainit na araw.',
            'Nagpapatong ang dalawa, at ang lumang orange rust ay maaaring magmukhang brown rust kapag nawala na ang maliwanag na spora. Ang sample na sinuri ng agriculture officer o laboratoryo ang magkukumpirma ng uri, at ang kumpirmasyong iyon lang ang dapat magpasya sa barayti o gamutan.',
          ],
        },
        {
          id: 'spread-and-risk',
          heading: 'Paano kumakalat ang Kalawang at saan ang panganib',
          paragraphs: [
            'Ang mga spora ng Kalawang ay dala ng hangin, at ang basang dahon ang nagpapahintulot ng impeksyon. Maaaring magbago ang kulay ng buong bukid sa loob ng isa hanggang dalawang linggo kapag angkop ang panahon sa fungus.',
            'Hindi kailangan ng fungus ang may sakit na tanim para dumating: maaari itong dalhin ng hangin. Kaya hindi kayang protektahan ng malinis na binhi lang ang bukid sa Kalawang.',
            'Pinapatay ng malalang impeksyon ang bahagi ng dahong kailangan ng halaman, kaya bumababa ang tonelada at ang asukal. Nakadepende sa barayti at sa kung gaano kaaga nagsimula ang laki ng lugi.',
          ],
        },
        {
          id: 'prevention',
          heading: 'Pag-iwas',
          paragraphs: [
            'Ang matibay na barayti ang pangunahing depensa. Pumili ng barayting inirekomenda sa inyong lugar, at itanong nang tiyak ang tungkol sa Kalawang dahil nag-iiba ang katatagan sa brown rust at orange rust.',
            'Huwag itanim ang iisang barayti sa buong sakahan. Ang paghahalo ang nagpapakalat ng panganib, at maaaring magbago ang fungus paglipas ng panahon.',
            'Maglakad sa bukid kapag mainit at mahalumigmig ang panahon at tingnan ang ilalim ng dahon, kung saan pinakamadaling makita ang butlig.',
          ],
        },
        {
          id: 'management',
          heading: 'Paggamot',
          paragraphs: [
            'Iulat agad sa agriculture officer ang biglaan at malalang pagkalat. Nakadepende sa bilis ng pagkakita at sa lokal na gabay kung may magagawa pa.',
            'Walang pangalan ng produkto, aktibong sangkap o dami sa gabay na ito. Anumang desisyon sa kemikal ay nangangailangan ng lokal na payo batay sa kumpirmadong uri ng Kalawang, sa barayti, sa yugto ng paglaki, at sa rehistro sa Pilipinas.',
            'Itala kung aling mga barayti ang tinatamaan ng Kalawang sa inyong bukid at ibahagi ito sa opisina. Ang pagpili ng barayti sa susunod na tanim ang pinakamapagkakatiwalaang pangmatagalang kontrol.',
          ],
        },
        {
          id: 'what-the-app-reports',
          heading: 'Ano ang sinasabi ng app',
          paragraphs: [
            'Ipinapakita ng app ang Rust bilang isang posibleng kondisyon batay sa itsura ng dahon. Hindi nito tinutukoy kung brown rust o orange rust, at hindi nito makukumpirma ang diagnosis.',
            'Kung kailangan mo ang tiyak na uri para sa isang desisyon, sabihin ito nang malinaw sa pag-uulat at hilingin na masuri ang sample.',
          ],
        },
      ],
    },
  },
  smut: {
    displayName: 'Smut (itim na latigo)',
    shortName: 'Smut',
    summary: 'Mahabang itim na latigo na tumutubo sa dulo ng usbong, ang pinakamalinaw na palatandaan ng Smut.',
    conditionLabel: 'Sakit na dala ng fungus',
    appObservation: 'Itim at mahabang parang latigo na tumutubo sa gitnang usbong o tangkay.',
    signs: [
      'Manipis na parang latigong tumutubo sa dulo ng usbong o sa gilid na usbong, karaniwang 25 hanggang 150 cm ang haba.',
      'Kulay abo ang latigo sa umpisa, saka nagpapalabas ng maraming itim at parang pulbos na spora.',
      'Mga halamang mukhang damo, na maraming manipis na usbong sa isang kumpol.',
      'Makikitid, matitigas at tuwid na dahon, manipis na tangkay at maiikling buko.',
      'Sa ratoon, kumpol na nagkakawatak-watak sa maraming maliliit na usbong.',
    ],
    whereToLook: 'Ang dulo ng tubo, at ang mga gilid na usbong ng mas matatandang tangkay.',
    impact:
      'Nasa loob ng halaman ang Smut at hindi na ito mapapagaling kapag tinamaan na ang halaman. Bawat latigo ay naglalabas ng napakaraming spora na dinadala ng hangin sa kalapit na bukid. Ang malalang apektadong bukid ay maaaring mawalan ng malaking ani at patuloy na magpapasa ng sakit sa susunod na tanim kung gagawing ratoon.',
    prevention: [
      'Magtanim ng matibay at inirekomendang barayti.',
      'Kumuha lang ng tanim mula sa malinis at nasuring pinagkukunan.',
      'Huwag magtanim ng tubo mula sa bukid na may Smut.',
      'Madalas suriin ang bagong tanim at tanggalin agad ang anumang latigo pagkalitaw nito.',
    ],
    management: [
      'Magtanim ng matibay at inirekomendang barayti.',
      'Kumuha lang ng tanim mula sa malinis at nasuring pinagkukunan, hindi kailanman sa bukid na may Smut.',
      'Madalas suriin ang bagong tanim at agad bunutin ang halamang may latigo.',
      'Takpan ng supot ang latigo bago ito tanggalin para hindi mapadpad ang mga spora.',
      'Huwag gawing ratoon ang malalang apektadong bukid. Magtanim muli ng malinis na tanim.',
      'Linisin ang gamit at tsinelas o bota kapag lumilipat ng bukid.',
    ],
    detail:
      'Dahil nasa loob ng halaman ang fungus, problema ng buong sakahan ang Smut, hindi ng isang halaman lang. Ang agarang pagtanggal ng latigo ay nagpapababa ng spora sa hangin, pero maaaring nahawa na ang mga halaman sa paligid. Kaya ang matibay na barayti at malinis na tanim ang gumagawa ng karamihan ng trabaho, at hindi sapat ang pagbunot ng latigo lang kapag malala na ang bukid.',
    guide: {
      intro:
        'Ang Smut ng tubo ay sakit na dala ng fungus na nasa loob ng halaman. Ipinapaliwanag dito ang latigo, ang iba pang palatandaan, kung paano ito lumilipat sa bawat bukid, at bakit mas mahalaga ang malinis na tanim kaysa sa anumang iisang gawain sa bukid.',
      sections: [
        {
          id: 'what-smut-is',
          heading: 'Ano ang Smut',
          paragraphs: [
            'Ang Smut ay sanhi ng fungus na Sporisorium scitamineum. Lumalaki ang fungus sa loob ng tubo at hindi lang nakadikit sa ibabaw, kaya hindi na mapapagaling ang halamang may sakit pagkatapos itanim.',
            'Problema ito ng buong sakahan. Ang halamang mukhang normal ay maaaring may dala nang fungus, at ang susunod na ratoon ang maaaring magpakita ng palatandaan.',
          ],
        },
        {
          id: 'the-whip',
          heading: 'Ang latigo',
          paragraphs: [
            'Ang pinakamalinaw na palatandaan ay mahaba at manipis na latigo na tumutubo sa dulo ng usbong o sa gilid na usbong. Karaniwan itong 25 hanggang 150 cm ang haba.',
            'Kulay abo ang latigo sa umpisa, saka naglalabas ng maraming itim at parang pulbos na spora. Bawat latigo ay makapagbibigay ng napakaraming spora na dinadala ng hangin sa kalapit na bukid.',
            'Ang latigo ay ang sandaling nagiging nakikita ang sakit, hindi ang sandaling dumating ito. Pagdating ng mga latigo, maaaring nahawa na ang iba pang halaman sa bukid.',
          ],
        },
        {
          id: 'other-signs',
          heading: 'Iba pang palatandaan',
          paragraphs: [
            'Ang apektadong kumpol ay maaaring magmukhang damo: maraming manipis na usbong sa isang kumpol, makikitid at matitigas na dahon, at manipis na tangkay na may maiikling buko.',
            'Sa ratoon, ang kumpol na nagkakawatak-watak sa maraming maliliit na usbong ay isa pang dahilan para maghanap ng latigo. Nagpapatong ang mga palatandaang ito sa ibang problema, kaya paalala ito para magsuri, hindi diagnosis.',
          ],
        },
        {
          id: 'how-it-spreads',
          heading: 'Paano ito kumakalat',
          paragraphs: [
            'Pangunahing kumakalat ang Smut sa pamamagitan ng may sakit na tanim at ng sporang dala ng hangin. Ang paglipat ng tubo mula sa apektadong bukid ang pinakatiyak na paraan para magsimula ang sakit sa ibang lugar.',
            'Dahil buhay ang fungus sa loob ng halaman, ang pag-iwan sa apektadong bukid bilang ratoon ay nagpapanatili ng sakit sa bukid para sa susunod na tanim.',
          ],
        },
        {
          id: 'prevention',
          heading: 'Pag-iwas',
          paragraphs: [
            'Magtanim ng matibay na barayting inirekomenda sa inyong lugar, at kumuha lang ng tanim mula sa malinis at nasuring pinagkukunan. Huwag magtanim ng tubo mula sa bukid na may Smut, kahit mukhang malusog ang karamihan nito.',
            'Madalas suriin ang bagong tanim para makita ang latigo habang kakaunti pa ito. Linisin ang gamit at tsinelas o bota kapag lumilipat ng bukid bilang karaniwang kalinisan.',
            'Huwag gawing ratoon ang malalang apektadong bukid. Magtanim ng malinis na tanim, at itanong sa opisina kung anong barayti ang gagamitin.',
          ],
        },
        {
          id: 'management',
          heading: 'Paggamot',
          paragraphs: [
            'Tanggalin agad ang mga latigo, at takpan ito ng supot bago putulin para hindi mapadpad ang mga spora. Nababawasan nito ang spora sa hangin, pero hindi nito napapagaling ang mga halaman sa paligid.',
            'Hindi sapat ang pagbunot ng latigo lang kapag malala na ang bukid. Ang mahalagang desisyon ay kung gagawin pa bang ratoon ang bukid.',
            'Walang pangalan ng gamot na kemikal para sa Smut ang gabay na ito. Magtanong sa agriculture officer bago magpasya sa anumang kemikal.',
          ],
        },
      ],
    },
  },
  rssi: {
    displayName: 'RSSI (pulang-guhit na kaliskis na insekto)',
    shortName: 'RSSI',
    summary:
      'Red-Striped Soft Scale Insect: peste na sumisipsip ng katas, dumarami sa mga ibabang dahon, at nilalagyan ng malagkit na likido at itim na amag ang mga ito.',
    conditionLabel: 'Peste (insekto)',
    appObservation:
      'Maliliit na insektong may pulang guhit na nagkukumpulan sa ilalim ng mga ibabang dahon.',
    signs: [
      'Maliliit na insektong may pulang guhit, bata at matanda, sa mga ibabang dahon muna, saka umaakyat pataas.',
      'Naninilaw na mga dahon, lalo na malapit sa puno.',
      'Malagkit na likidong parang pulot sa ibabaw ng dahon.',
      'Itim na amag na tumutubo sa malagkit na likido, kaya mukhang marumi ang tubo.',
      'Natutuyo ang mga dahon at, sa malalang kaso, namamatay.',
    ],
    whereToLook:
      'Ang ilalim ng mga ibabang dahon muna. Tingnan ang ilalim ng bawat dahon at hindi ang ibabaw, dahil doon nakatira ang kumpol, at maaaring hindi pa lumitaw ang itim na amag kahit marami na ang peste.',
    impact:
      'Sinisipsip ng insekto ang katas at hinaharangan ng amag ang liwanag, kaya mas kaunti ang paglaki at asukal ng halaman. Mabilis itong kumakalat sa bukid-bukid, at ang paglilipat ng may peste na tanim ay isang kilalang paraan ng pagkalat nito. Mahirap itong makita sa umpisa, kaya mahalaga ang lingguhang pagsusuri.',
    prevention: [
      'Tingnan ang ilalim ng mga ibabang dahon linggu-linggo, lalo na sa gilid ng bukid.',
      'Huwag maglipat ng tubo o tanim palabas sa bukid na may peste.',
      'Linisin ang gamit, bota at damit pagkatapos magtrabaho sa bukid na may peste.',
      'Panatilihing walang damo at ligaw na tubo sa gilid ng bukid.',
      'Protektahan ang likas na kaaway ng peste sa pamamagitan ng pag-iwas sa hindi kinakailangang pag-spray ng malawakang pamatay-insekto.',
    ],
    management: [
      'Maglakad sa bukid kada linggo at tingnan ang ilalim ng mga ibabang dahon.',
      'Tanggalin at sirain ang mga dahong maraming peste, kasama ang mga natabunan ng itim na amag, ayon sa lokal na gabay.',
      'Huwag maglipat ng tubo o tanim palabas sa bukid na may peste.',
      'Linisin ang gamit at tsinelas o bota pagkatapos magtrabaho sa apektadong lugar.',
      'Iulat agad sa Sugar Regulatory Administration, sa Department of Agriculture, sa PHILSURIN o sa lokal na agriculture officer ang pinaghihinalaang peste, dahil mahalaga ang opisyal na talaan at pagsusuri ng sample, at mas mahalaga ang pagkilos ng buong lugar kaysa sa isang sakahan lang.',
      'Kontrolin ang damo sa gilid ng bukid dahil ilang damo ang maaaring tirahan ng insekto.',
      'Magtanong sa opisina bago gumamit ng anumang kemikal, huwag magpasya nang mag-isa.',
    ],
    detail:
      'Unang natuklasan ang RSSI sa Pampanga noong 2022 at nakumpirma sa ilang bahagi ng Negros noong unang bahagi ng 2025. Itinuturing itong problema ng buong lugar, hindi ng isang sakahan lang: ang paggamot sa isang bukid habang may peste ang mga kapitbahay ay nag-aanyaya ng muling pagpasok nito, kaya ang tugon sa Pilipinas ay gumagamit ng sabay-sabay na pagmamatyag at pag-uulat. Nakatutulong na ring pigilan ito ng mga likas na kaaway, tulad ng mga putakting parasito at kapaki-pakinabang na fungus, kaya iniiwasan ang paulit-ulit na malawakang pag-spray. Ang siyentipikong pangalan nito ay Pulvinaria tenuivalvata.',
    guide: {
      intro:
        'Ang Red-Striped Soft Scale Insect (RSSI) ay peste na sumisipsip ng katas, hindi sakit sa dahon. Maaari itong ipakita ng app bilang posibleng kondisyon mula sa larawan, pero hindi ito patunay. Ipinapaliwanag dito kung ano ang hahanapin, bakit ito problema ng buong lugar, at ano ang dapat gawin.',
      sections: [
        {
          id: 'what-rssi-is',
          heading: 'Ano ang RSSI',
          paragraphs: [
            'Ang RSSI ay malambot na kaliskis na insektong sumisipsip ng katas ng tubo. May pulang guhit ito, at dumarami muna sa mga ibabang dahon bago umakyat pataas.',
            'Ang siyentipikong pangalan nito ay Pulvinaria tenuivalvata.',
            'Kinukuha ng pagsipsip ang katas. Nagpapalabas din ang insekto ng malagkit na likidong parang pulot, at tumutubo rito ang itim na amag na humaharang sa liwanag at nagpapamukhang marumi sa tubo.',
          ],
        },
        {
          id: 'where-to-look',
          heading: 'Saan titingin',
          paragraphs: [
            'Magsimula sa ilalim ng mga ibabang dahon, at tingnan din ang gilid ng bukid at hindi lang ang loob. Doon pinakamadaling makita ang kumpol bago pa ito kumalat.',
            'Hanapin ang paninilaw malapit sa puno ng dahon, malagkit na likido at itim na amag. Madalas lumitaw lang ang amag kapag matagal nang may peste, kaya huwag itong hintayin bilang unang palatandaan.',
            'Maglakad sa bukid linggu-linggo. Ang lingguhang pagsusuri ang nagpapahintulot na makita nang maaga ang peste na mahirap makita.',
          ],
        },
        {
          id: 'area-problem',
          heading: 'Bakit ito problema ng buong lugar',
          paragraphs: [
            'Kumakalat ang RSSI sa pagitan ng mga bukid, at ang paglilipat ng may peste na tanim ay isang kilalang paraan ng pagkalat nito. Ang paggamot sa isang sakahan habang may peste ang kapitbahay ay nag-aanyaya ng muling pagpasok.',
            'Kaya ang tugon sa Pilipinas ay gumagamit ng sabay-sabay na pagmamatyag at pag-uulat. Iulat agad sa Sugar Regulatory Administration, sa Department of Agriculture, sa PHILSURIN o sa lokal na agriculture officer ang pinaghihinalaang peste.',
            'Huwag maglipat ng tubo o tanim palabas sa bukid na may peste, at linisin ang gamit, bota at damit pagkatapos magtrabaho roon.',
          ],
        },
        {
          id: 'prevention-and-field-hygiene',
          heading: 'Pag-iwas at kalinisan sa bukid',
          paragraphs: [
            'Ang lingguhang pagtingin sa ilalim ng mga ibabang dahon, malinis na gamit at tsinelas o bota, at hindi paglilipat ng tanim palabas sa apektadong bukid ang mga praktikal na batayan.',
            'Panatilihing walang damo at ligaw na tubo sa gilid ng bukid dahil ilang damo ang maaaring tirahan ng insekto. Protektahan ang mga likas na kaaway tulad ng putakting parasito at kapaki-pakinabang na fungus sa pamamagitan ng pag-iwas sa hindi kinakailangang malawakang pag-spray.',
            'Ituring ang pinaghihinalaang peste bilang bagay na dapat iulat at kumpirmahin, hindi harapin nang mag-isa.',
          ],
        },
        {
          id: 'management-and-treatment',
          heading: 'Paggamot',
          paragraphs: [
            'Walang pangalan ng pestisidyo, aktibong sangkap o dami sa gabay na ito. Anumang desisyon sa kemikal ay nangangailangan ng napatunayang lokal na pahintulot at dapat sundin ang label sa Pilipinas at ang rehistro ng FPA.',
            'Ang listahan ng Registered Products ng FPA ang opisyal na lugar para tingnan kung ano ang rehistrado. Ang pagiging nakarehistro ay hindi rekomendasyon para sa RSSI, sa inyong barayti o sa inyong bukid, at hindi angkop sa Pilipinas ang payo sa produktong galing sa ibang bansa.',
            'Magtanong sa agriculture officer o sa SRA bago gumamot, at pagsamahin ang ulat at ang talaan ng bukid para makita ng tugon ng buong lugar ang kabuuang larawan.',
          ],
        },
        {
          id: 'what-the-app-reports',
          heading: 'Ano ang sinasabi ng app',
          paragraphs: [
            'Limang uri ang kayang ipakita ng app sa pag-scan, at isa roon ang RSSI. Maaaring ipakita ng scan ang RSSI bilang posibleng kondisyon, pero resulta lang iyon mula sa larawan at hindi patunay na may peste.',
            'Anuman ang ipakita ng scan, itala rin ang RSSI bilang nakita mo sa bukid, may larawan at pangalan ng bukid. Iyon ang magagamit ng susunod na pagbisita.',
          ],
        },
      ],
    },
  },
};

/** Plain-language captions for the bundled photos, keyed by `FieldGuideImage.assetKey`. */
export const fieldGuideImageCaptionsTl: Record<string, string> = {
  'reference_healthy.jpg': 'Malusog na kumpol ng tubo na pantay ang luntiang dahon',
  'reference_mosaic.jpg': 'Dahong may batik na magkakaibang mapusyaw at maitim na berde',
  'reference_rust.jpg': 'Kahel-kayumangging butlig ng kalawang sa ilalim ng dahon',
  'healthy/01-healthy.jpg': 'Malinis at pantay na luntiang dahon ng malusog na kumpol',
  'mosaic/01-mosaic.jpg': 'Mapusyaw na berdeng guhit sa luntiang dahon',
  'rust/01-rust.jpg': 'Kahel-kayumangging butlig ng kalawang sa dahon',
  'smut/01-smut.jpg': 'Isang mahabang latigo na tumutubo sa ibabaw ng taniman',
  'smut/02-smut.jpg': 'Ilang latigong nakabaluktot sa bukid na may Smut',
  'rssi/01-rssi.jpg': 'Mga insektong may pulang guhit na nagkukumpulan sa dahon',
  'rssi/02-rssi.jpg': 'Maraming insektong may puting balot sa isang dahon',
};
