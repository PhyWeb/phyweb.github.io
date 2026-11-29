const $ = document.querySelector.bind(document);

/*----------------------------------------------------------------------------------------------
--------------------------------------------VIDEOLIST-------------------------------------------
----------------------------------------------------------------------------------------------*/
export default class VIDEOLIST {
  constructor() {
    this.list;

  }
  loadXHR(_url, _type, _callback, _onError){
    let xhr = new XMLHttpRequest;
    xhr.onload = function () {
      const ok = this.status === undefined || this.status === 0 || (this.status >= 200 && this.status < 300);
      if (!ok) {
        console.error(`Erreur HTTP ${this.status} lors du chargement de ${_url}`);
        if (typeof _onError === "function") _onError(new Error(`HTTP ${this.status}`));
        return;
      }
      _callback(this.response);
    };
    xhr.onerror = function (e) {
      console.error(`Erreur lors du chargement de ${_url}:`, e);
      if (typeof _onError === "function") _onError(e);
    };
    xhr.responseType = _type;
    xhr.open('GET', _url);
    xhr.send(null);
  }

  _showLoadError(){
    const listEl = $("#video-list");
    if (listEl) {
      listEl.innerHTML = '<p class="has-text-danger p-2">Impossible de charger la liste des vidéos.</p>';
    }
  }

  init(_url){
    this.loadXHR(_url, "text", _response => {
      // Analyse du contenu JSON
      try {
        this.list = JSON.parse(_response);
      } catch (e) {
        console.error(`Erreur lors de la lecture de ${_url}:`, e);
        this._showLoadError();
        return;
      }

      if (!this.list || !this.list.videos) {
        return;
      }
      //console.log("videolist loaded", this.list);

      // Création des éléments de l'interface
      // Parcours des catégories
      for(let el0 of this.list.videos){
        let p = document.createElement("p");
        p.classList.add("menu-label");
        p.innerHTML = el0.title;
        $("#video-list").appendChild(p);

        let ul = document.createElement("ul");
        ul.classList.add("menu-list");

        // Parcours des éléments de la catégorie
        for(let el1 of el0.elements){

          let li = this.createIconText(el1)
          ul.appendChild(li);
          if(el1.type == "folder"){
            let ul2 = document.createElement("ul");
            ul2.classList.add("is-hidden"); // Fermé par défaut
            for(let el2 of el1.videos){
              let li2 = this.createIconText(el2)
              ul2.appendChild(li2);
            }
            
            li.appendChild(ul2);
          }
          if(el1.type == "video"){
            // TODO
          }

        }
        $("#video-list").appendChild(ul);
      }
    }, () => {
      this._showLoadError();
    });
  }

  createIconText(_el){
    let li = document.createElement("li");
    let i = document.createElement("i");
    let a = document.createElement("a");
    i.classList.add("fa-solid")
    if(_el.type == "folder"){
      i.classList.add("fa-folder-open");
      a.classList.add("has-text-weight-bold");

      a.addEventListener("click", ()=>{
        if (!a.nextSibling) return;
        const isHidden = a.nextSibling.classList.contains("is-hidden");
        
        document.querySelectorAll("#video-list .menu-list > li > ul").forEach((ul) => {
          ul.classList.add("is-hidden");
        });
        
        if (isHidden) {
          a.nextSibling.classList.remove("is-hidden");
        }
      });
    } else {
      i.classList.add("fa-film");
      a.classList.add("video-item");
      if (_el.path !== undefined) {
        a.dataset.path = _el.path;
      }

      const selectVideo = () => {
        $("#open-video").disabled = false;

        document.querySelectorAll(".video-item").forEach((e)=>{
          e.classList.remove("is-active");
        });

        a.classList.add("is-active");

        $("#video-thumbnail").src = "assets/" + _el.thumb;
        $("#video-description").innerHTML = _el.description;
      };

      a.addEventListener("click", selectVideo);
      a.addEventListener("dblclick", () => {
        selectVideo();
        $("#open-video")?.click();
      });
    }

    let span = document.createElement("span");
    span.classList.add("icon")
    let span2 = document.createElement("span");
    span.appendChild(i);
    span2.append(" " + _el.title);

    
    a.appendChild(span);
    a.appendChild(span2);
    a.classList.add("icon-text")

    li.appendChild(a);

    return li;
  }

  getSelectedPath() {
    const active = document.querySelector(".video-item.is-active");
    if (!active || !active.dataset || !active.dataset.path) {
      return null;
    }
    return active.dataset.path;
  }
}