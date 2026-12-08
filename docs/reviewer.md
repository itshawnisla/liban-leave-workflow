# Q&A reviewer

Para sa buong group. Buksan ang file habang binabasa ang sagot, tapos ipaliwanag sa sariling salita.

## Demo (4 hanggang 5 minuto)

1. Gumawa ng bagong account sa **Create an account**, department: Accounting.
2. Mag-file ng Vacation leave na bukas ang simula. Lalabas ang error: kailangan ng 5 araw na notice.
3. Palitan ang petsa ng may kasamang weekend o holiday. Ipakita ang bilang ng araw at ang holiday na libre. Galing iyon sa Nager.Date.
4. I-file, i-edit, tapos ipakita na nabawasan ang available.
5. Mag-login bilang `head@liban.example`. Subukang mag-reject nang walang reason (may error), tapos i-approve.
6. Mag-login bilang `hr@liban.example`. I-approve, tapos ipakita ang Calendar, Reports at People.
7. Mag-file ng isa pa bilang employee, tapos i-delete.

Gumamit ng dalawang browser o incognito window para hindi paulit-ulit ang login.

## Mga posibleng tanong

**Paano kino-compute ang working days?**
`countWorkingDays` sa `src/lib/dates.js`. Iniisa-isa ng loop ang mga petsa mula simula hanggang dulo. Nilalaktawan (`continue`) ang Sabado, Linggo at holiday. `Set` ang holidays para mabilis ang check.

**Paano kino-compute ang balance? Bakit walang balance column?**
Available = credits - used - pending (`computeAvailable`). Kinukuha ang used at pending sa `leave_requests` tuwing hihingin (`src/services/balances.js`). Kung naka-save ang balance, puwede itong magkamali kapag may na-cancel o na-edit. Iyon mismo ang problema sa papel.

**Bakit kasama ang pending sa bawas?**
Para hindi makapag-file ng dalawang request na parehong kasya sa balance pero sobra kapag pinagsama.

**Ano ang middleware? Nasaan ang role check?**
Function na dinadaanan ng request bago ang route. Sa `src/middleware/auth.js`: hinahanap ng `loadUser` kung sino ang naka-login, at hinaharang ng `requireRole('hr')` ang ibang role. 401 kung hindi naka-login, 403 kung mali ang role.

**Nakatago naman ang link sa ibang role. Bakit kailangan pa ng check sa server?**
Puwedeng tawagin ang API nang walang page, halimbawa sa Postman. Ang server lang ang mapagkakatiwalaan.

**Puwede bang i-approve ng HR ang sarili niyang leave? Puwede bang laktawan ang head?**
Hindi. Tingnan ang `stepFor` sa `src/lib/leaveRules.js`. Kapag head ang nag-file, diretso sa HR. Kapag walang head ang department, sa HR din.

**Nasaan ang async? Bakit kailangan?**
Sa `getHolidays` (`src/services/holidays.js`), `await fetch(...)`. Habang naghihintay sa API, nakakasagot pa rin ang server sa ibang user.

**Ano ang mangyayari kapag down ang holiday API?**
May 5 segundong timeout (`AbortSignal.timeout`). Gagamitin ang naka-save sa database. Kung wala, ang built-in na listahan, at sasabihin ng page na baka kulang ang movable holidays. Tuloy ang pag-file.

**Bakit fake ang API sa tests?**
Para pumasa ang tests kahit walang internet, at para masubukan ang mga error gaya ng timeout at 500. Nasa `tests/holidays.test.js`.

**Ipakita ang isang custom error.**
`ConflictError` sa `src/errors.js`, anak ng `AppError`. Tinatapon ng `checkBalance`, sinasalo ng `errorHandler` sa `src/middleware/errors.js`, at nagiging 409 na may mensahe. Ipinapakita iyon ng page sa itaas ng form.

**Bakit may `?` at `@name` sa SQL?**
Hiwalay ang data sa SQL command, kaya hindi gagana ang SQL injection.

**Paano iniimbak ang password at login?**
Hashed ng bcrypt ang password. Pagka-login, may random token sa HttpOnly cookie na hindi mababasa ng JavaScript. Hash lang ng token ang nasa database.

**Ano ang transaction sa `file` ng `src/services/leaves.js`?**
Magkasama ang pag-check ng overlap at balance at ang pag-save. Kahit dalawang beses ma-click ang button, isa lang ang mase-save. May test nito: "two clicks at the same time save only one request".

**Bakit hindi `new Date()` lang ang gamit sa petsa ngayon?**
UTC ang oras ng server sa Render. Kapag 7 AM sa Pilipinas, kahapon pa roon. Kaya may `todayInManila`.

**`dependencies` at `devDependencies`? `npm install` at `npm ci`?**
Kailangan ng tumatakbong system ang `dependencies`; pang-test at pang-build lang ang `devDependencies`. Eksaktong sinusunod ng `npm ci` ang `package-lock.json`.

**Ano ang pagkakaiba ng delete at cancel?**
Delete: wala pang pumipirma, kaya tuluyang nabubura. Cancel: naiiwan ang record at mga pirma, at bumabalik ang araw sa balance.

**Nawawala ba ang data sa Render?**
Oo, kapag nag-restart ang free plan. Nilalagyan ulit ng `seedIfEmpty` ng sample data ang database.
