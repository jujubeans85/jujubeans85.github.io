// Offline conversation. The same source runs in JavaScriptCore and in the browser.
(function (root) {
  "use strict";
  const greeting = "Fancy a little laugh, a chat about your day, or a hand picking one thing to do?";
  const starters = ["A little laugh", "Talk about my day", "One thing at a time"];
  const jokes = [
    "I told the kettle a secret. It promised to keep a lid on it.",
    "Two parrots sat on a perch. One said, ‘Can you smell fish?’",
    "I bought a belt made of watches. Complete waist of time.",
    "The garden fork has asked for a day off. It’s been under a lot of mulch.",
    "My new book about glue is magnificent. I simply can’t put it down.",
    "I asked the calendar for a date. It offered me the whole month.",
    "I used to be a baker. I kneaded a change.",
    "I packed a picnic for two. The seagull and I disagree about who the second person was.",
    "The tide and I have a very easy friendship. It comes round twice a day and never stays for washing up.",
    "The magpie does a marvellous dawn concert. I just wish it sold tickets to the afternoon show.",
    "I asked the radio for something quiet. It put on an ad for power tools.",
    "Someone said to let the tea draw. I’ve left it a pencil and gone for a biscuit.",
    "I made a list of things to do in the garden. So far I’ve done the sitting-down-to-make-a-list part.",
    "My neighbour grows prizewinning herbs. I asked how she finds the thyme.",
    "I tried a new recipe. It said ‘serves four’. We’ll never know. There were only two of us.",
    "My beach towel has a special talent. It can bring home half the beach.",
    "I put a biscuit aside for later. Turns out later was about eleven seconds away.",
    "I gave the washing line the day off. It looked a bit highly strung.",
    "The crossword wanted four letters for ‘relax’. I put it down. Seemed close enough.",
    "A kookaburra laughed just as I sat on the folding chair. I got up and checked every hinge.",
    "The pelican and I had lunch by the water. Splendid company, but you should have seen the size of the bill.",
    "I’ve mastered the trick to folding a fitted sheet. Call it abstract art.",
    "I planted a row of mint and gave it a corner of the garden. It appears to have read that as a starting point.",
    "A friend asked if I could keep a pot plant alive. I said, ‘How long are you going away?’"
  ];
  const clean = value => String(value || "").toLowerCase().replace(/[’']/g, "").replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();
  const choices = (text, options, extra) => Object.assign({text, options, help:false, review:false, note:"", useModel:false}, extra);
  const urgent = s => /\b(emergency|call 000|ambulance|overdose|overdosed|took too many (pills|tablets)|trouble breathing|struggling to breathe|cant get my breath|house is on fire|house on fire|chest pain|cant breathe|cannot breathe|cant get up|cannot get up|fell down|i fell|ive fallen|i have fallen|i just fell|hurt myself|kill myself|end my life|want to die|suicidal|heavily bleeding|bleeding heavily|someone is hurting me|help me now|cant wake .+ up)\b/.test(s.replace(/\b(?:i fell|ive fallen|i have fallen) in love\b/g, "liked"));
  const mentionsHealth = s => /\b(medicine|medication|tablets?|pills?|dosage|insulin|pain|dizzy|doctor|diagnos\w*|prescri\w*|bleed\w*|injur\w*|sick|symptom\w*|overdose|unwell|faint\w*|dose|hospital|treat\w*)\b/.test(s);
  const privateData = s => /\b(pin number|password|bank account|card number|verification code|credit card|bank details|passcode)\b|(?:\d[\s-]?){6,}/.test(s);
  function create(config = {}) {
    const person = String(config.person || "your family").trim().slice(0, 48) || "your family";
    const familyNames = (Array.isArray(config.familyNames) ? config.familyNames : []).map(clean).filter(Boolean);
    const name = clean(person);
    const replaceName = value => value.split("TRUSTED_PERSON").join(person);
    let topic = "";
    let stage = 0;
    let turns = 0;
    let nextSuggestion = 4;
    let offers = 0;
    let lastNote = "";
    let lastReply = null;
    let lastSuggestions = [];
    let noSuggestions = false;
    const today = new Date();
    // Use the local calendar date even across DST changes. The launch-day joke starts the cycle.
    const day = (Date.UTC(today.getFullYear(), today.getMonth(), today.getDate()) - Date.UTC(2026, 11, 9)) / 86400000;
    let jokeIndex = ((day % jokes.length) + jokes.length) % jokes.length;
    function setTopic(name) { topic = name; stage = 0; }
    function joke() {
      setTopic("jokes");
      const line = jokes[jokeIndex++ % jokes.length];
      return choices(line, ["Another one", "My turn", "Different subject"]);
    }
    function review(note) {
      return choices("These are your words. You can change them or leave them here.", [], {review:true, note});
    }
    function remember(value) {
      if (value && !urgent(clean(value)) && !privateData(clean(value)) && !mentionsHealth(clean(value))) lastNote = value.slice(0, 500);
    }
    function respond(input, settings) {
      const raw = String(input || "").trim().slice(0, 700);
      const words = " " + clean(raw) + " ";
      const s = (name ? words.split(" " + name + " ").join(" chosencontact ") : words).trim();
      const allowSuggestions = settings ? settings.allowSuggestions !== false : true;
      const r = dispatch(raw, s, allowSuggestions);
      r.text = replaceName(r.text);
      r.options = r.options.map(replaceName);
      if(r.text) lastReply = r.text;
      lastSuggestions = r.options.slice();
      return r;
    }
    function dispatch(raw, s, allowSuggestions) {
      turns++;
      if (!s) return choices("Take your time. What would you like?", starters);
      if (urgent(s)) {
        setTopic("help"); lastNote = "";
        return choices("If you need urgent help, tap Help, then call 000. This chat hasn’t called or alerted anyone.", ["Open Help"], {help:true});
      }
      if (/\b(stop talking about chosencontact|dont (mention|ask about) chosencontact|no more chosencontact|leave chosencontact out|stop mentioning chosencontact|no chosencontact)\b/.test(s)) {
        noSuggestions = true;
        if(topic === "note") setTopic("");
        return choices("Of course. I’ll leave that subject alone.", starters);
      }
      if (/^(stop|stop chat|please stop|goodbye|bye|finish|all done|enough|quiet|leave me alone)( please)?$/.test(s)) {
        setTopic("quiet");
        return choices("Of course. You can put the phone down. We can chat another time.", ["Start again"]);
      }
      if (privateData(s)) {
        setTopic(""); lastNote = "";
        return choices("Please keep codes and private numbers out of the chat. Shall we change the subject?", ["Different subject", "Finish"]);
      }
      if (/^(open help|help|i need help|im lost|where am i)$/.test(s)) {
        setTopic("help");
        return choices("Use Help to call someone you know, or call 000 in an emergency. This chat can’t see your location or call for you.", ["Open Help"], {help:true});
      }
      if (mentionsHealth(s)) {
        setTopic("help");
        return choices("Is there someone you’d like to speak to about that? A GP or pharmacist can help with health or medicine questions. Tap Help to reach a person.", ["Open Help", "Different subject"], {help:true});
      }
      if (/^(say that again|repeat( that)?|what did you say)$/.test(s) && lastReply) return choices(lastReply, lastSuggestions);
      if (/^(different subject|something else|change (the )?subject|start again|hello|hi|hey|good morning|good evening)$/.test(s)) {
        setTopic(""); return choices(greeting, starters);
      }
      const direct = /^(?:please\s+)?(?:tell|text|message)\s+(.+)$/i.exec(raw);
      if (direct && name && s.match(/^(please )?(tell|text|message) chosencontact\b/)) {
        const words = direct[1].split(/\s+/);
        const suffix = words.slice(name.split(" ").length).join(" ").replace(/^(?:that|saying)\s+/i, "").trim();
        if(suffix) { setTopic(""); return review(suffix); }
      }
      if (/\b(write|send|draft|make|save) (a |an |my )?(note|message|text)( for| to)? chosencontact\b/.test(s) || /^(tell chosencontact|note for chosencontact|show my note)$/.test(s)) {
        if(lastNote && !noSuggestions) return review(lastNote);
        setTopic("note"); return choices("What would you like the note to say? You’ll get to read it before choosing whether to send it.", ["Cancel"]);
      }
      if (/^(cancel|never mind|no thanks|leave it here)$/.test(s)) {
        setTopic(""); return choices("Certainly. We can leave it there.", starters);
      }
      if (topic === "note") { setTopic(""); return review(raw); }
      if (/\b(joke|jokes|make me laugh|little laugh|another one|tell me another|funny one)\b/.test(s)) return joke();
      if (/^(my turn|ive got a joke)$/.test(s) && topic === "jokes") {
        setTopic("yourjoke"); return choices("The microphone is yours. What’s your opening line?", ["Your turn instead"]);
      }
      if (s === "your turn instead") return joke();
      if (topic === "yourjoke") {
        if(stage++ === 0) return choices("I’ll bite. What’s the punchline?", ["Your turn instead"]);
        setTopic("jokes"); return choices("You had me waiting for that one. Good timing!", ["Another one", "Different subject"]);
      }
      if (/\b(tell me the time|what time is it|what day is it|what is the date|whats the date|what day is today)\b/.test(s)) {
        const now = new Date();
        return choices("Your phone shows " + now.toLocaleString("en-AU", {weekday:"long", day:"numeric", month:"long", hour:"numeric", minute:"2-digit"}) + ".", starters);
      }
      if (/\b(who are you|are you (chosencontact|real|human|a person)|is this chosencontact)\b/.test(s))
        return choices("I’m a chat companion on your phone. You can use the call buttons on the home screen to reach a person.", starters);
      if (/\b(lonely|sad|upset|worried|anxious|frightened|frustrated|scared|miss him|miss her|feeling low)\b/.test(s)) {
        setTopic("listen"); return choices("That sounds hard. Would you like to say a little more, or speak to someone you know?", ["Stay and chat", "Open Help", "Different subject"]);
      }
      if (/\b(one thing at a time|help me focus|overwhelmed|too much to do|where do i start|i forgot|i forget|cant remember)\b/.test(s)) {
        setTopic("focus"); return choices("We can do one thing at a time. What’s one thing you’d like to do?", ["Have a rest", "Put the radio on", "Different subject"]);
      }
      if(s === "put the radio on" || /\b(play|turn on|start) (the )?(radio|2gb)\b/.test(s))
        return choices("Tap Back, then tap 2GB Radio on the home screen.", ["Different subject"]);
      if(s === "have a rest") {setTopic("quiet"); return choices("A rest sounds lovely. The chat can wait.", ["Start again"]);}
      if (/^(talk about my day|my day|chat about my day)$/.test(s)) {
        setTopic("day"); return choices("What’s one little thing from today you’d like to talk about?", ["Something good", "A quiet day", "Different subject"]);
      }
      if (s === "something good") {setTopic("day"); return choices("What was the good bit?", ["Different subject"]);}
      if (s === "a quiet day") {setTopic("day"); stage = 1; return choices("Quiet days have their charms. What do you enjoy doing on one?", ["A little laugh", "Different subject"]);}
      if(topic === "focus") {
        if(stage++ === 0) return choices("Let’s stick with that. What’s the first small step?", ["Done", "Pause"]);
        if(/^(done|finished|did it|all sorted)$/.test(s)) {setTopic("");return choices("That’s one thing ticked off. Nice work. Shall we leave it there?", ["Finish", "A little laugh"]);}
        if(s === "pause") {setTopic("quiet");return choices("Of course. You can pick it up when you’re ready.", ["Start again"]);}
        return choices("One step is plenty for now. Would you like to pause or keep going?", ["Pause", "Done"]);
      }
      if(topic === "listen") {
        if (s === "stay and chat") return choices("Of course. What’s on your mind?", ["Different subject", "Open Help"]);
        return choices("Thank you for telling me. Would you like to say more, or take your mind off it for a moment?", ["A little laugh", "Open Help"], {useModel:true});
      }
      const positive = /\b(loved|lovely|wonderful|fantastic|proud|happy|beautiful|delicious|laughed|blossom|bloomed|great|enjoyed|made me smile)\b/.test(s);
      if (positive && allowSuggestions && !noSuggestions && turns >= nextSuggestion) {
        nextSuggestion = turns + 7; remember(raw);
        const lines = ["That sounds like a bright spot. TRUSTED_PERSON would love to hear that, if you fancy sharing it.",
          "That’s a story worth keeping. Would you like to put those words in a note for TRUSTED_PERSON?",
          "What a lovely detail. Shall we keep chatting, or make a little note for TRUSTED_PERSON?"];
        return choices(lines[offers++ % lines.length], ["Note for TRUSTED_PERSON", "Leave it here", "Different subject"]);
      }
      const themes = [
        ["garden", /\b(flowers?|roses?|garden\w*|birds?|magpies?|lorikeets?|plants?|orchids?|petunias?|tomatoes|poppies)\b/, "What caught your eye first?", "Colour or scent — which do you notice first?"],
        ["food", /\b(cook\w*|bak\w*|cake|biscuit\w*|dinner|breakfast|lunch|recipe|tea|coffee)\b/, "What’s your favourite part of it?", "Is that how you usually have it, or do you like to change it up?"],
        ["music", /\b(music|songs?|band|singer|radio|dance|dancing)\b/, "Is it the tune or the words that get you?", "Do you like to sing along or leave that to the professionals?"],
        ["family", /\b(family|grand\w*|daughter|son|sister|brother|mum|dad)\b/, "What would you like to tell me about them?", "What was the bit that stuck with you?"]
      ];
      for (const row of themes) {
        const namedFamily = row[0] === "family" && familyNames.some(relative => (" " + s + " ").includes(" " + relative + " "));
        if((row[1].test(s) || namedFamily) && topic !== row[0]) {
          setTopic(row[0]); remember(raw);
          return choices(row[2], ["Different subject", "A little laugh"], {useModel:true});
        }
      }
      const ongoing = themes.find(row => row[0] === topic);
      if(ongoing) {
        remember(raw);
        if(stage++ === 0) return choices(ongoing[3], ["Different subject", "A little laugh"], {useModel:true});
        setTopic("story"); return choices("Thank you for telling me about it. Is there more to the story?", ["A little laugh", "Finish"], {useModel:true});
      }
      if(topic === "day" || topic === "story") {
        remember(raw);
        const prompts = ["Which bit would you keep if you could bottle a minute of it?", "What happened next?", "Shall we stay with that story, or have a change?"];
        return choices(prompts[Math.min(stage++, prompts.length - 1)], ["Different subject", "A little laugh"], {useModel:true});
      }
      setTopic("story"); remember(raw);
      return choices("Tell me a bit more about that. What part is on your mind?", ["A little laugh", "One thing at a time"], {useModel:true});
    }
    return {respond};
  }
  root.MaCompanion = {create, greeting, starters:starters.slice()};
})(typeof globalThis === "object" ? globalThis : this);
